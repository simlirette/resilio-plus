"""Polar AccessLink client (read-only): OAuth, user registration, GET.

Client id/secret: config/secrets.local.yaml -> polar. Token: config/polar_token.local.yaml
(gitignored). Error messages never contain the token or the client secret.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional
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


def _token_path() -> Path:
    return _config_dir() / "polar_token.local.yaml"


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


def _save_token(record: dict) -> None:
    path = _token_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    try:
        tmp.write_text(yaml.safe_dump(record, sort_keys=True), encoding="utf-8")
        tmp.replace(path)
    except OSError:
        tmp.unlink(missing_ok=True)
        raise PolarError("config", "Couldn't save the Polar token.") from None


def load_token() -> dict:
    path = _token_path()
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None
    except yaml.YAMLError:
        raise PolarError("config", "config/polar_token.local.yaml is not valid YAML.") from None
    if not isinstance(data, dict) or not data.get("access_token"):
        raise PolarError("config", f"Polar isn't connected. {RECONNECT}")
    return data


def exchange_code(code: str, now: Optional[datetime] = None) -> dict:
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
    record = {
        "access_token": token,
        "user_id": str(user_id),
        "obtained_at": (now or datetime.now(timezone.utc)).isoformat(),
        "expires_in": body.get("expires_in"),
    }
    registration = _post(f"{API_URL}/users", json={"member-id": MEMBER_ID}, headers=_headers(token))
    if registration.status_code in (200, 201):
        registered = "new"
    elif registration.status_code == 409:
        registered = "existing"
    elif registration.status_code in (401, 403):
        raise PolarError("auth", f"Polar refused the user registration. {RECONNECT}")
    else:
        raise PolarError("network", f"Polar returned {registration.status_code} when registering the user. {RECONNECT}")
    _save_token(record)
    return {"user_id": record["user_id"], "registered": registered, "expires_in": record["expires_in"]}


def token_status() -> dict:
    try:
        record = load_token()
    except PolarError:
        return {"connected": False}
    obtained = record.get("obtained_at")
    expires_in = record.get("expires_in")
    expires_at = None
    if obtained and isinstance(expires_in, (int, float)):
        expires_at = (datetime.fromisoformat(obtained) + timedelta(seconds=expires_in)).isoformat()
    return {"connected": True, "user_id": record.get("user_id"), "obtained_at": obtained, "expires_at": expires_at}


def get(path: str, params: Optional[dict] = None) -> Any:
    """GET an AccessLink path. 204/404 mean "no data" and return None."""
    token = load_token()["access_token"]
    try:
        response = requests.get(f"{API_URL}{path}", params=params, headers=_headers(token), timeout=TIMEOUT)
    except requests.RequestException:
        raise PolarError("network", "Couldn't reach Polar.") from None
    if response.status_code in (204, 404):
        return None
    if response.status_code in (401, 403):
        raise PolarError("auth", f"Polar rejected the token. {RECONNECT}")
    if response.status_code == 429:
        raise PolarError("rate_limit", "Polar rate limit reached. Try again in 15 minutes.")
    if response.status_code != 200:
        raise PolarError("network", f"Polar returned {response.status_code}.")
    return _json(response)
