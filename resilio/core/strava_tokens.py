"""Strava tokens: one shared row, used by `resilio sync` and by the HYROX app's `strava` Edge Function.

The tokens live only in ``public.strava_tokens`` in the HYROX app's Supabase project (service role
only, never readable by the app login). Each client reads the current access token there; when it
is about to expire, the client takes a short lock (``strava_token_claim``), refreshes it with Strava
and writes back what Strava returns (``strava_token_save``), or drops the lock on failure
(``strava_token_release``). The lock expires by itself, so a crashed client never blocks the other.

``config/secrets.local.yaml`` keeps only the Strava app credentials (client id / secret). Its old
token fields seed the row once (:func:`seed_from_secrets`) and are then removed from the file.
"""

from __future__ import annotations

import logging
import os
import socket
import time
from pathlib import Path
from typing import Any, Callable, Optional, Protocol
from uuid import uuid4

import yaml
from pydantic import BaseModel

logger = logging.getLogger(__name__)

REFRESH_MARGIN_S = 300  # refresh when the access token has less than 5 minutes left
LOCK_SECONDS = 60
WAIT_FOR_OTHER_S = 20  # how long to wait for another client's refresh before giving up
TOKEN_FIELDS = ("access_token", "refresh_token", "token_expires_at")


class StravaTokenError(Exception):
    """No shared token, or the refresh could not complete."""


class StravaTokens(BaseModel):
    refresh_token: str
    access_token: Optional[str] = None
    expires_at: Optional[int] = None
    version: int = 0

    def valid(self, now: float, margin: int = REFRESH_MARGIN_S) -> bool:
        return bool(self.access_token and self.expires_at and self.expires_at - margin > now)


class TokenStore(Protocol):
    def read(self) -> Optional[StravaTokens]: ...
    def claim(self, owner: str, seconds: int) -> Optional[StravaTokens]: ...
    def save(self, owner: str, tokens: StravaTokens) -> bool: ...
    def release(self, owner: str) -> None: ...
    def put(self, tokens: StravaTokens, only_if_missing: bool = False) -> bool: ...


class SupabaseTokenStore:
    """``TokenStore`` on the HYROX app's Supabase (service-role REST + the lock functions)."""

    def __init__(self, db: Any, athlete_id: str) -> None:
        self.db, self.athlete_id = db, athlete_id

    @staticmethod
    def _row(row: Optional[dict]) -> Optional[StravaTokens]:
        if not row:
            return None
        return StravaTokens(
            refresh_token=row["refresh_token"], access_token=row.get("access_token"),
            expires_at=row.get("expires_at"), version=row.get("version") or 0,
        )

    def read(self) -> Optional[StravaTokens]:
        rows = self.db.select("strava_tokens", {
            "select": "refresh_token,access_token,expires_at,version", "athlete_id": f"eq.{self.athlete_id}",
        })
        return self._row(rows[0] if rows else None)

    def claim(self, owner: str, seconds: int) -> Optional[StravaTokens]:
        rows = self.db.rpc("strava_token_claim", {"p_athlete": self.athlete_id, "p_owner": owner, "p_seconds": seconds})
        return self._row(rows[0] if rows else None)

    def save(self, owner: str, tokens: StravaTokens) -> bool:
        return bool(self.db.rpc("strava_token_save", {
            "p_athlete": self.athlete_id, "p_owner": owner, "p_refresh": tokens.refresh_token,
            "p_access": tokens.access_token, "p_expires": tokens.expires_at,
        }))

    def release(self, owner: str) -> None:
        self.db.rpc("strava_token_release", {"p_athlete": self.athlete_id, "p_owner": owner})

    def put(self, tokens: StravaTokens, only_if_missing: bool = False) -> bool:
        return bool(self.db.rpc("strava_token_put", {
            "p_athlete": self.athlete_id, "p_refresh": tokens.refresh_token, "p_access": tokens.access_token,
            "p_expires": tokens.expires_at, "p_only_if_missing": only_if_missing,
        }))


def new_owner() -> str:
    return f"resilio-{socket.gethostname()}-{os.getpid()}-{uuid4().hex[:8]}"


def current_access_token(
    store: TokenStore,
    refresh: Callable[[str], dict],
    *,
    owner: Optional[str] = None,
    now: Callable[[], float] = time.time,
    sleep: Callable[[float], None] = time.sleep,
    wait_s: float = WAIT_FOR_OTHER_S,
) -> str:
    """A valid access token from the shared row; refreshes under the lock when it is about to expire.

    ``refresh(refresh_token)`` calls Strava and returns ``{access_token, refresh_token, expires_at}``.
    When another client holds the lock, waits for its refresh (polls the row) instead of refreshing too.
    """
    t = store.read()
    if t is None:
        raise StravaTokenError(
            "No Strava token in the shared store. Run `resilio auth url` then `resilio auth exchange --code ...`."
        )
    if t.valid(now()):
        return str(t.access_token)
    owner = owner or new_owner()
    deadline = now() + wait_s
    while True:
        got = store.claim(owner, LOCK_SECONDS)
        if got is not None:
            if got.valid(now()):  # another client refreshed between our read and the claim
                store.release(owner)
                return str(got.access_token)
            try:
                fresh = refresh(got.refresh_token)
            except Exception:
                store.release(owner)
                raise
            tokens = StravaTokens(
                refresh_token=fresh.get("refresh_token") or got.refresh_token,
                access_token=fresh["access_token"], expires_at=int(fresh["expires_at"]),
            )
            if not store.save(owner, tokens):
                # The lock ran out mid-refresh and someone else took it: our token still works,
                # theirs is the one stored. Nothing to undo.
                logger.warning("Strava token saved by another client while refreshing; using the fresh token")
            return str(tokens.access_token)
        if now() >= deadline:
            raise StravaTokenError("Another client is refreshing the Strava token. Try again in a minute.")
        sleep(1.0)
        t = store.read()
        if t is not None and t.valid(now()):
            return str(t.access_token)


def strip_secret_tokens(secrets_path: Path) -> bool:
    """Remove the old token fields from ``secrets.local.yaml`` (client id / secret stay)."""
    if not secrets_path.exists():
        return False
    data = yaml.safe_load(secrets_path.read_text(encoding="utf-8")) or {}
    strava = data.get("strava") or {}
    if not any(strava.get(k) for k in TOKEN_FIELDS):
        return False
    for k in TOKEN_FIELDS:
        strava[k] = None
    data["strava"] = strava
    secrets_path.write_text(yaml.safe_dump(data, default_flow_style=False, sort_keys=False), encoding="utf-8")
    return True


def seed_from_secrets(store: TokenStore, secrets_path: Path) -> str:
    """One time: the yaml's tokens become the shared row (never overwriting one), then leave the yaml.

    Returns ``seeded`` / ``present`` / ``missing`` (no row and no token to seed from)."""
    if store.read() is not None:
        strip_secret_tokens(secrets_path)
        return "present"
    data = yaml.safe_load(secrets_path.read_text(encoding="utf-8")) if secrets_path.exists() else {}
    strava = (data or {}).get("strava") or {}
    if not strava.get("refresh_token"):
        return "missing"
    store.put(StravaTokens(
        refresh_token=strava["refresh_token"], access_token=strava.get("access_token"),
        expires_at=strava.get("token_expires_at"),
    ), only_if_missing=True)
    if store.read() is None:
        raise StravaTokenError("Seeding the shared Strava token failed (nothing stored).")
    strip_secret_tokens(secrets_path)
    return "seeded"


_STORE: Optional[TokenStore] = None


def token_store(repo_root: Optional[Path] = None) -> TokenStore:
    """The shared store for this process (seeded from the yaml the first time it is needed)."""
    global _STORE
    if _STORE is None:
        from resilio.core.applink.client import AppLinkError, connect
        from resilio.core.config import get_repo_root

        root = Path(repo_root) if repo_root else get_repo_root()
        try:
            db, athlete_id = connect(root)
        except AppLinkError as exc:
            raise StravaTokenError(f"Shared Strava token store unavailable: {exc}") from exc
        store = SupabaseTokenStore(db, athlete_id)
        seed_from_secrets(store, root / "config" / "secrets.local.yaml")
        _STORE = store
    return _STORE


__all__ = [
    "LOCK_SECONDS", "REFRESH_MARGIN_S", "StravaTokenError", "StravaTokens", "SupabaseTokenStore", "TokenStore",
    "current_access_token", "seed_from_secrets", "strip_secret_tokens", "token_store",
]
