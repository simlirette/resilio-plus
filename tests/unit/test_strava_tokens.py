"""Shared Strava token store: one row, a refresh lock, the yaml seeds it once."""

from __future__ import annotations

from pathlib import Path
from typing import Optional

import pytest
import yaml

from resilio.core import strava_tokens as st
from resilio.core.strava_tokens import StravaTokenError, StravaTokens


class Clock:
    def __init__(self, t: float = 1_000_000.0) -> None:
        self.t = t

    def __call__(self) -> float:
        return self.t

    def sleep(self, s: float) -> None:
        self.t += s


class MemoryStore:
    """Same rules as the SQL functions: claim when free / expired / own; save only with the lock."""

    def __init__(self, clock: Clock, row: Optional[StravaTokens] = None) -> None:
        self.clock, self.row = clock, row
        self.lock_owner: Optional[str] = None
        self.lock_until = 0.0
        self.calls: list[str] = []
        self.on_sleep = None

    def read(self):
        self.calls.append("read")
        return self.row.model_copy() if self.row else None

    def claim(self, owner, seconds):
        self.calls.append(f"claim:{owner}")
        if self.row is None:
            return None
        if self.lock_owner in (None, owner) or self.lock_until < self.clock():
            self.lock_owner, self.lock_until = owner, self.clock() + seconds
            return self.row.model_copy()
        return None

    def save(self, owner, tokens):
        self.calls.append(f"save:{owner}")
        if self.lock_owner != owner:
            return False
        self.row = tokens.model_copy(update={"version": self.row.version + 1})
        self.lock_owner = None
        return True

    def release(self, owner):
        self.calls.append(f"release:{owner}")
        if self.lock_owner == owner:
            self.lock_owner = None

    def put(self, tokens, only_if_missing=False):
        if only_if_missing and self.row is not None:
            return False
        self.row = tokens
        self.lock_owner = None
        return True


def _refresher(log: list, access="a2", refresh="r2", ttl=21600, clock: Optional[Clock] = None):
    def refresh_fn(rt: str) -> dict:
        log.append(rt)
        return {"access_token": access, "refresh_token": refresh, "expires_at": int((clock or Clock())()) + ttl}
    return refresh_fn


def test_valid_token_is_used_without_refresh_or_lock():
    clock = Clock()
    store = MemoryStore(clock, StravaTokens(refresh_token="r1", access_token="a1", expires_at=int(clock()) + 3600))
    log: list = []
    assert st.current_access_token(store, _refresher(log), now=clock, sleep=clock.sleep) == "a1"
    assert log == [] and not any(c.startswith("claim") for c in store.calls)


def test_expiring_token_is_refreshed_under_the_lock_and_written_back():
    clock = Clock()
    store = MemoryStore(clock, StravaTokens(refresh_token="r1", access_token="a1", expires_at=int(clock()) + 60))
    log: list = []
    token = st.current_access_token(store, _refresher(log, clock=clock), owner="cli", now=clock, sleep=clock.sleep)
    assert token == "a2" and log == ["r1"]
    assert store.row.refresh_token == "r2" and store.row.access_token == "a2" and store.row.version == 1
    assert store.lock_owner is None


def test_two_clients_one_refresh_the_other_waits_for_it():
    """The Edge Function holds the lock; resilio waits and uses the token it saves (no 2nd refresh)."""
    clock = Clock()
    store = MemoryStore(clock, StravaTokens(refresh_token="r1", access_token="a1", expires_at=int(clock()) - 10))
    assert store.claim("edge", 60) is not None  # the function is refreshing right now
    log: list = []
    edge_done = {"n": 0}

    def sleep(s: float) -> None:
        clock.sleep(s)
        edge_done["n"] += 1
        if edge_done["n"] == 2:  # the function finishes while resilio waits
            store.save("edge", StravaTokens(refresh_token="rE", access_token="aE", expires_at=int(clock()) + 21600))

    token = st.current_access_token(store, _refresher(log), owner="cli", now=clock, sleep=sleep)
    assert token == "aE" and log == []  # resilio never called Strava
    assert store.row.refresh_token == "rE"


def test_refresh_done_between_read_and_claim_is_reused():
    clock = Clock()
    store = MemoryStore(clock, StravaTokens(refresh_token="r1", access_token="a1", expires_at=int(clock()) - 10))
    real_claim = store.claim

    def claim(owner, seconds):  # another client saved a fresh token just before our claim
        store.row = StravaTokens(refresh_token="rX", access_token="aX", expires_at=int(clock()) + 21600, version=1)
        return real_claim(owner, seconds)

    store.claim = claim  # type: ignore[method-assign]
    log: list = []
    assert st.current_access_token(store, _refresher(log), owner="cli", now=clock, sleep=clock.sleep) == "aX"
    assert log == [] and store.lock_owner is None


def test_failed_refresh_releases_the_lock():
    clock = Clock()
    store = MemoryStore(clock, StravaTokens(refresh_token="r1", access_token=None, expires_at=None))

    def boom(rt):
        raise RuntimeError("Strava 400")

    with pytest.raises(RuntimeError):
        st.current_access_token(store, boom, owner="cli", now=clock, sleep=clock.sleep)
    assert store.lock_owner is None and "release:cli" in store.calls


def test_a_stuck_lock_is_taken_over_once_it_expires():
    clock = Clock()
    store = MemoryStore(clock, StravaTokens(refresh_token="r1", access_token="a1", expires_at=int(clock()) - 10))
    store.lock_owner, store.lock_until = "crashed", clock() + 5  # a client died mid-refresh
    log: list = []
    token = st.current_access_token(store, _refresher(log, clock=clock), owner="cli", now=clock, sleep=clock.sleep)
    assert token == "a2" and log == ["r1"] and store.row.version == 1


def test_gives_up_when_the_other_client_never_finishes():
    clock = Clock()
    store = MemoryStore(clock, StravaTokens(refresh_token="r1", access_token="a1", expires_at=int(clock()) - 10))
    store.lock_owner, store.lock_until = "edge", clock() + 600
    with pytest.raises(StravaTokenError, match="Another client"):
        st.current_access_token(store, _refresher([]), owner="cli", now=clock, sleep=clock.sleep, wait_s=5)


def test_no_shared_token_is_a_clear_error():
    with pytest.raises(StravaTokenError, match="No Strava token"):
        st.current_access_token(MemoryStore(Clock()), _refresher([]))


def test_strava_keeps_the_old_refresh_token_when_it_returns_none():
    clock = Clock()
    store = MemoryStore(clock, StravaTokens(refresh_token="r1", access_token=None, expires_at=None))
    st.current_access_token(store, lambda rt: {"access_token": "a2", "refresh_token": None, "expires_at": int(clock()) + 100},
                            owner="cli", now=clock, sleep=clock.sleep)
    assert store.row.refresh_token == "r1"


# ------------------------------------------------------------------ seed once from the yaml


def _secrets(tmp_path: Path, **strava) -> Path:
    p = tmp_path / "secrets.local.yaml"
    p.write_text(yaml.safe_dump({"strava": {"client_id": "123", "client_secret": "s", **strava},
                                 "hyrox_app": {"supabase_url": "http://x"}}), encoding="utf-8")
    return p


def test_seed_moves_the_yaml_tokens_to_the_store_and_empties_them(tmp_path):
    path = _secrets(tmp_path, access_token="a0", refresh_token="r0", token_expires_at=123)
    store = MemoryStore(Clock())
    assert st.seed_from_secrets(store, path) == "seeded"
    assert store.row == StravaTokens(refresh_token="r0", access_token="a0", expires_at=123)
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    assert data["strava"] == {"client_id": "123", "client_secret": "s", "access_token": None, "refresh_token": None,
                              "token_expires_at": None}
    assert data["hyrox_app"] == {"supabase_url": "http://x"}  # nothing else touched


def test_seed_never_overwrites_the_shared_row(tmp_path):
    path = _secrets(tmp_path, refresh_token="old-yaml-token")
    store = MemoryStore(Clock(), StravaTokens(refresh_token="current", access_token="a", expires_at=9))
    assert st.seed_from_secrets(store, path) == "present"
    assert store.row.refresh_token == "current"
    assert yaml.safe_load(path.read_text(encoding="utf-8"))["strava"]["refresh_token"] is None


def test_seed_without_any_token(tmp_path):
    assert st.seed_from_secrets(MemoryStore(Clock()), _secrets(tmp_path)) == "missing"


# ------------------------------------------------------------------ Supabase calls


class FakeRest:
    def __init__(self, rows=None, rpc_result=None):
        self.rows, self.rpc_result, self.calls = rows or [], rpc_result, []

    def select(self, table, params):
        self.calls.append(("select", table, dict(params)))
        return self.rows

    def rpc(self, fn, args):
        self.calls.append(("rpc", fn, dict(args)))
        return self.rpc_result


def test_supabase_store_uses_the_lock_functions():
    db = FakeRest(rows=[{"refresh_token": "r", "access_token": "a", "expires_at": 5, "version": 3}], rpc_result=[])
    s = st.SupabaseTokenStore(db, "ath")
    assert s.read() == StravaTokens(refresh_token="r", access_token="a", expires_at=5, version=3)
    assert db.calls[0][2]["athlete_id"] == "eq.ath"
    assert s.claim("cli", 60) is None  # held by someone else: the function returns no row
    db.rpc_result = True
    assert s.save("cli", StravaTokens(refresh_token="r2", access_token="a2", expires_at=9)) is True
    s.release("cli")
    s.put(StravaTokens(refresh_token="r0"), only_if_missing=True)
    assert [c[1] for c in db.calls if c[0] == "rpc"] == [
        "strava_token_claim", "strava_token_save", "strava_token_release", "strava_token_put"]
    assert db.calls[2][2] == {"p_athlete": "ath", "p_owner": "cli", "p_refresh": "r2", "p_access": "a2", "p_expires": 9}
    assert db.calls[4][2]["p_only_if_missing"] is True


def test_get_valid_token_goes_through_the_shared_store(monkeypatch):
    from resilio.core import strava

    clock = Clock()
    store = MemoryStore(clock, StravaTokens(refresh_token="r1", access_token="old", expires_at=0))
    monkeypatch.setattr(st, "token_store", lambda repo_root=None: store)
    seen = {}

    def fake_refresh(client_id, client_secret, refresh_token):
        seen.update(client_id=client_id, refresh_token=refresh_token)
        return {"access_token": "new", "refresh_token": "r2", "expires_at": 4_000_000_000}

    monkeypatch.setattr(strava, "refresh_access_token", fake_refresh)

    class Cfg:
        class secrets:
            class strava:
                client_id, client_secret = "123", "s"

    assert strava.get_valid_token(Cfg) == "new"  # type: ignore[arg-type]
    assert seen == {"client_id": "123", "refresh_token": "r1"} and store.row.refresh_token == "r2"
    monkeypatch.setattr(st, "token_store", lambda repo_root=None: MemoryStore(clock))
    with pytest.raises(strava.StravaAuthError, match="No Strava token"):
        strava.get_valid_token(Cfg)  # type: ignore[arg-type]
