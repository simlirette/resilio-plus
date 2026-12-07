"""Polar AccessLink OAuth. The token lives in Supabase (public.polar_tokens, service role only), read by the `wellness` Edge Function. Error messages never contain the token or the client secret."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional, Protocol
from urllib.parse import urlencode

import requests
import yaml

from resilio.core.config import get_repo_root

AUTH_URL = "https://flow.polar.com/oauth2/authorization"
TOKEN_URL = "https://polarremote.com/v2/oauth2/token"
API_URL = "https://www.polaraccesslink.com/v3"
REDIRECT_URI = "http://localhost"
MEMBER_ID = "resilio-athlete"
TIMEOUT = 30
RECONNECT = "Run `resilio polar auth url`, approve, then `resilio polar auth exchange --code CODE`."


class PolarError(Exception):
    """A failed Polar request. Messages never contain credentials."""

    def __init__(self, error_type: str, message: str) -> None:
        super().__init__(message)
        self.error_type = error_type
        self.message = message


def _config_dir() -> Path:
    return get_repo_root() / "config"


def client_credentials() -> tuple[str, str]:
    path = _config_dir() / "secrets.local.yaml"
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else {}
    except yaml.YAMLError:
        raise PolarError("config", "config/secrets.local.yaml is not valid YAML.") from None
    data = data or {}
    if not isinstance(data, dict):
        raise PolarError("config", "config/secrets.local.yaml must be a mapping with a polar section.")
    section = data.get("polar") or {}
    if not isinstance(section, dict):
        raise PolarError("config", "config/secrets.local.yaml must be a mapping with a polar section.")
    client_id = str(section.get("client_id") or "").strip()
    client_secret = str(section.get("client_secret") or "").strip()
    if not client_id or not client_secret:
        raise PolarError(
            "config",
            "Add polar.client_id and polar.client_secret to config/secrets.local.yaml (from admin.polaraccesslink.com).",
        )
    return client_id, client_secret


def authorization_url() -> str:
    client_id, _ = client_credentials()
    query = urlencode({"response_type": "code", "client_id": client_id, "redirect_uri": REDIRECT_URI})
    return f"{AUTH_URL}?{query}"


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}", "Accept": "application/json"}


def _json(response: Any) -> Any:
    try:
        return response.json()
    except ValueError:
        raise PolarError("schema", "Polar returned a response that is not JSON.") from None


def _post(url: str, **kwargs: Any) -> Any:
    try:
        return requests.post(url, timeout=TIMEOUT, **kwargs)
    except requests.RequestException:
        raise PolarError("network", "Couldn't reach Polar.") from None


LEGACY_TOKEN_FILE = "polar_token.local.yaml"


class TokenStore(Protocol):
    def save(self, record: dict) -> None: ...
    def load(self) -> Optional[dict]: ...


class SupabaseTokenStore:
    """public.polar_tokens through the service-role REST client (resilio.core.applink.client.SupabaseRest)."""

    def __init__(self, db: Any, athlete_id: str) -> None:
        self.db = db
        self.athlete_id = athlete_id

    def save(self, record: dict) -> None:
        self.db.upsert(
            "polar_tokens",
            [{
                "athlete_id": self.athlete_id,
                "access_token": record["access_token"],
                "polar_user_id": record["user_id"],
                "obtained_at": record["obtained_at"],
                "expires_at": record.get("expires_at"),
            }],
            on_conflict="athlete_id",
        )

    def load(self) -> Optional[dict]:
        rows = self.db.select("polar_tokens", {"select": "polar_user_id,obtained_at,expires_at", "athlete_id": f"eq.{self.athlete_id}"})
        return rows[0] if rows else None


def _expires_at(obtained: datetime, expires_in: Any) -> Optional[str]:
    return (obtained + timedelta(seconds=expires_in)).isoformat() if isinstance(expires_in, (int, float)) else None


def _save(store: TokenStore, record: dict) -> None:
    try:
        store.save(record)
    except Exception as exc:  # AppLinkError or network: never echo the token
        raise PolarError("config", f"Couldn't save the Polar token to Supabase ({type(exc).__name__}).") from None


def exchange_code(code: str, store: TokenStore, now: Optional[datetime] = None) -> dict:
    client_id, client_secret = client_credentials()
    response = _post(
        TOKEN_URL,
        auth=(client_id, client_secret),
        data={"grant_type": "authorization_code", "code": code, "redirect_uri": REDIRECT_URI},
        headers={"Accept": "application/json"},
    )
    if response.status_code in (400, 401, 403):
        raise PolarError("auth", f"Polar rejected the code. {RECONNECT}")
    if response.status_code != 200:
        raise PolarError("network", f"Polar returned {response.status_code} for the token request.")
    body = _json(response)
    if not isinstance(body, dict):
        raise PolarError("schema", "Polar's token response is not a JSON object.")
    token = body.get("access_token")
    user_id = body.get("x_user_id")
    if not token or user_id is None:
        raise PolarError("schema", "Polar's token response has no access token or user id.")
    registration = _post(f"{API_URL}/users", json={"member-id": MEMBER_ID}, headers=_headers(token))
    if registration.status_code in (200, 201):
        registered = "new"
    elif registration.status_code == 409:
        registered = "existing"
    elif registration.status_code in (401, 403):
        raise PolarError("auth", f"Polar refused the user registration. {RECONNECT}")
    else:
        raise PolarError("network", f"Polar returned {registration.status_code} when registering the user. {RECONNECT}")
    obtained = now or datetime.now(timezone.utc)
    record = {"access_token": token, "user_id": str(user_id), "obtained_at": obtained.isoformat(),
              "expires_at": _expires_at(obtained, body.get("expires_in"))}
    _save(store, record)
    return {"user_id": record["user_id"], "registered": registered, "expires_at": record["expires_at"]}


def token_status(store: TokenStore) -> dict:
    try:
        row = store.load()
    except Exception as exc:
        raise PolarError("config", f"Couldn't read the Polar connection from Supabase ({type(exc).__name__}).") from None
    if not row:
        return {"connected": False}
    return {"connected": True, "user_id": row.get("polar_user_id"), "obtained_at": row.get("obtained_at"),
            "expires_at": row.get("expires_at")}


def move_legacy_token(store: TokenStore) -> dict:
    """One-time: config/polar_token.local.yaml (slice 1) → Supabase, then delete the file."""
    path = _config_dir() / LEGACY_TOKEN_FILE
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None
    except yaml.YAMLError:
        raise PolarError("config", f"config/{LEGACY_TOKEN_FILE} is not valid YAML.") from None
    if not isinstance(data, dict) or not data.get("access_token") or not data.get("user_id"):
        raise PolarError("config", f"No local Polar token to move (config/{LEGACY_TOKEN_FILE}).")
    obtained_text = str(data.get("obtained_at") or datetime.now(timezone.utc).isoformat())
    record = {"access_token": data["access_token"], "user_id": str(data["user_id"]), "obtained_at": obtained_text,
              "expires_at": _expires_at(datetime.fromisoformat(obtained_text), data.get("expires_in"))}
    _save(store, record)
    path.unlink()
    return {"moved": True, "user_id": record["user_id"]}
