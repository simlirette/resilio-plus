"""Supabase REST access for the HYROX app (coach side, service-role key, no browser).

Config comes from ``config/secrets.local.yaml`` → ``hyrox_app`` (the same block the app's
Node scripts read), with env overrides ``HYROX_SUPABASE_URL``, ``HYROX_SERVICE_ROLE_KEY`` and
``HYROX_ATHLETE_EMAIL``. The service-role key bypasses RLS: it never leaves this machine and
is never part of an error message.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable, Optional

import httpx
import yaml

PAGE = 1000
_TIMEOUT = httpx.Timeout(30.0, connect=10.0)


class AppLinkError(Exception):
    """kind: config | auth | not_found | network | api_error."""

    def __init__(self, kind: str, message: str) -> None:
        super().__init__(message)
        self.kind = kind
        self.message = message


@dataclass(frozen=True)
class AppLinkConfig:
    url: str
    service_key: str
    athlete_email: str


def load_app_config(repo_root: Optional[Path] = None) -> AppLinkConfig:
    if repo_root is None:
        from resilio.core.config import get_repo_root

        repo_root = get_repo_root()
    path = Path(repo_root) / "config" / "secrets.local.yaml"
    block: dict[str, Any] = {}
    if path.exists():
        data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
        block = data.get("hyrox_app") or {}
    url = os.environ.get("HYROX_SUPABASE_URL") or block.get("supabase_url")
    key = os.environ.get("HYROX_SERVICE_ROLE_KEY") or block.get("service_role_key")
    email = os.environ.get("HYROX_ATHLETE_EMAIL") or block.get("athlete_email")
    missing = [n for n, v in (("supabase_url", url), ("service_role_key", key), ("athlete_email", email)) if not v]
    if missing:
        raise AppLinkError(
            "config", f"Missing hyrox_app.{', hyrox_app.'.join(missing)} in config/secrets.local.yaml"
        )
    return AppLinkConfig(url=str(url).rstrip("/"), service_key=str(key), athlete_email=str(email))


def _in(values: Iterable[str]) -> str:
    """PostgREST ``in.(…)`` list with every value quoted."""
    def q(v: str) -> str:
        return '"' + v.replace("\\", "\\\\").replace('"', '\\"') + '"'

    return "in.(" + ",".join(q(v) for v in values) + ")"


class SupabaseRest:
    """Minimal PostgREST + admin-auth client. ``http`` is injectable for tests."""

    def __init__(self, url: str, service_key: str, http: Optional[httpx.Client] = None) -> None:
        self.url = url.rstrip("/")
        self._http = http or httpx.Client(timeout=_TIMEOUT)
        self._headers = {"apikey": service_key, "Authorization": f"Bearer {service_key}"}

    @classmethod
    def from_config(cls, cfg: AppLinkConfig) -> "SupabaseRest":
        return cls(cfg.url, cfg.service_key)

    # ------------------------------------------------------------ transport

    def _request(self, method: str, path: str, **kw: Any) -> httpx.Response:
        headers = {**self._headers, **kw.pop("headers", {})}
        last: Optional[Exception] = None
        for _ in range(2):  # one retry on a network error; HTTP errors are not retried
            try:
                resp = self._http.request(method, f"{self.url}{path}", headers=headers, **kw)
            except httpx.HTTPError as exc:
                last = exc
                continue
            if resp.status_code in (401, 403):
                raise AppLinkError("auth", f"Supabase refused the service-role key ({resp.status_code})")
            if resp.status_code >= 400:
                raise AppLinkError("api_error", f"{method} {path.split('?')[0]}: {resp.status_code} {resp.text[:300]}")
            return resp
        raise AppLinkError("network", f"{method} {path.split('?')[0]}: {type(last).__name__}")

    # ------------------------------------------------------------ tables

    def select(self, table: str, params: dict[str, str]) -> list[dict]:
        rows: list[dict] = []
        offset = 0
        while True:
            page = self._request(
                "GET", f"/rest/v1/{table}", params={**params, "limit": str(PAGE), "offset": str(offset)}
            ).json()
            rows.extend(page)
            if len(page) < PAGE:
                return rows
            offset += PAGE

    def upsert(self, table: str, rows: list[dict], on_conflict: str) -> int:
        for i in range(0, len(rows), 200):
            self._request(
                "POST",
                f"/rest/v1/{table}",
                params={"on_conflict": on_conflict},
                json=rows[i : i + 200],
                headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
            )
        return len(rows)

    def delete(self, table: str, params: dict[str, str]) -> int:
        resp = self._request(
            "DELETE", f"/rest/v1/{table}", params=params, headers={"Prefer": "return=representation"}
        )
        return len(resp.json() or [])

    def rpc(self, fn: str, args: dict[str, Any]) -> Any:
        """Call a Postgres function (``/rest/v1/rpc/<fn>``); returns its JSON result."""
        resp = self._request("POST", f"/rest/v1/rpc/{fn}", json=args)
        return resp.json() if resp.content else None

    # ------------------------------------------------------------ identity

    def find_user_id(self, email: str) -> Optional[str]:
        page = 1
        while True:
            data = self._request(
                "GET", "/auth/v1/admin/users", params={"page": str(page), "per_page": "200"}
            ).json()
            users = data.get("users", []) if isinstance(data, dict) else data
            for u in users:
                if str(u.get("email", "")).lower() == email.lower():
                    return str(u["id"])
            if len(users) < 200:
                return None
            page += 1

    def athlete_id(self, email: str) -> str:
        uid = self.find_user_id(email)
        if uid is None:
            raise AppLinkError("not_found", "No app login for hyrox_app.athlete_email (run the app seed first)")
        rows = self.select("athletes", {"select": "id", "auth_user_id": f"eq.{uid}"})
        if not rows:
            raise AppLinkError("not_found", "The app login has no athletes row (run the app seed first)")
        return str(rows[0]["id"])


def connect(repo_root: Optional[Path] = None) -> tuple[SupabaseRest, str]:
    """Client + the athlete id for the configured email."""
    cfg = load_app_config(repo_root)
    db = SupabaseRest.from_config(cfg)
    return db, db.athlete_id(cfg.athlete_email)


__all__ = ["AppLinkConfig", "AppLinkError", "SupabaseRest", "connect", "load_app_config", "_in"]
