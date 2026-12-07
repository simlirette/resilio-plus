"""Coach side of the cloud wellness (spec 2026-12-07-app-wellness-cloud-design.md).

The `wellness` Edge Function fetches Polar + Intervals.icu and resolves. This module only copies Supabase
into data/wellness/ (slice-1 file format) and uploads the local history once. It never fetches a
provider and never resolves. The service-role key is never printed.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

import httpx

from resilio.core import wellness_store as store
from resilio.core.applink.client import AppLinkConfig, AppLinkError

SOURCES = ("polar", "intervals")
GROUPS = ("sleep", "nightly_recharge", "activity", "wellness")
RAW_CONFLICT = "athlete_id,source,day,grp"
STALE_HOURS = 36

__all__ = ["AppLinkConfig", "AppLinkError", "MirrorRefused", "call_function", "mirror", "upload_history"]


class MirrorRefused(Exception):
    """The cloud lacks days the local copy has: mirroring would lose them."""


def _select(db: Any, table: str, athlete_id: str) -> list[dict]:
    return db.select(table, {"select": "*", "athlete_id": f"eq.{athlete_id}"})


def _raw_to_local(rows: list[dict]) -> dict[str, dict[str, dict]]:
    out: dict[str, dict[str, dict]] = {s: {} for s in SOURCES}
    for r in rows:
        rec: dict[str, Any] = {"fetched_at": r.get("fetched_at"), "values": r.get("vals") or {}}
        if r.get("provider_id"):
            rec["id"] = r["provider_id"]
        if r.get("device"):
            rec["device"] = r["device"]
        out.setdefault(r["source"], {}).setdefault(str(r["day"]), {})[r["grp"]] = rec
    return out


def _days_to_local(rows: list[dict]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for r in rows:
        row = dict(r.get("vals") or {})
        if r.get("src"):
            row["_src"] = r["src"]
        if r.get("rejected"):
            row["_rejected"] = r["rejected"]
        if row:
            out[str(r["day"])] = row
    return out


def _warnings(state: list[dict], now: datetime) -> list[str]:
    out: list[str] = []
    by = {r["source"]: r for r in state}
    for s in SOURCES:
        last = (by.get(s) or {}).get("last_success_at")
        if not last:
            out.append(f"{s}: no successful cloud sync yet.")
            continue
        hours = int((now - datetime.fromisoformat(str(last))).total_seconds() // 3600)
        if hours > STALE_HOURS:
            out.append(f"{s}: last cloud sync {hours} h ago; the morning schedule may be broken.")
    return out


def mirror(db: Any, athlete_id: str, now: Optional[datetime] = None) -> dict:
    now = now or datetime.now(timezone.utc)
    store.migrate_legacy()
    raw = _raw_to_local(_select(db, "wellness_raw", athlete_id))
    for s in SOURCES:
        missing = set(store.read_source(s)) - set(raw.get(s, {}))
        if missing:
            raise MirrorRefused(
                f"The cloud has no {s} data for {len(missing)} local day(s) (e.g. {min(missing)}); "
                "run `resilio wellness push-history` first."
            )
    days = _days_to_local(_select(db, "wellness_days", athlete_id))
    state = _select(db, "wellness_sync_state", athlete_id)
    for s in SOURCES:
        store.replace_source(s, raw.get(s, {}))
    store.write_resolved(days)
    by = {r["source"]: r for r in state}
    successes = [str(r["last_success_at"]) for r in state if r.get("last_success_at")]
    store.write_state({
        "last_sync_at": max(successes) if successes else None,
        "mirrored_at": now.isoformat(),
        "sources": {s: {k: (by.get(s) or {}).get(k) for k in ("last_attempt_at", "last_success_at", "last_error")} for s in SOURCES},
    })
    return {
        "ok": True,
        "sources": {s: {"ok": bool(by.get(s)) and not (by.get(s) or {}).get("last_error"),
                        "message": (by.get(s) or {}).get("last_error"),
                        "last_success_at": (by.get(s) or {}).get("last_success_at")} for s in SOURCES},
        "resolved_days": len(days),
        "warnings": _warnings(state, now),
    }


def upload_history(db: Any, athlete_id: str) -> int:
    rows: list[dict] = []
    for s in SOURCES:
        for day, groups in store.read_source(s).items():
            for grp, rec in (groups or {}).items():
                if grp not in GROUPS or not isinstance(rec, dict):
                    continue
                rows.append({"athlete_id": athlete_id, "source": s, "day": day, "grp": grp,
                             "vals": rec.get("values") or {}, "provider_id": rec.get("id"),
                             "device": rec.get("device"), "fetched_at": rec.get("fetched_at")})
    if rows:
        db.upsert("wellness_raw", rows, on_conflict=RAW_CONFLICT)
    return len(rows)


def call_function(cfg: AppLinkConfig, body: dict, http: Any = None) -> dict:
    client = http or httpx
    try:
        resp = client.post(
            f"{cfg.url}/functions/v1/wellness",
            headers={"Authorization": f"Bearer {cfg.service_key}", "Content-Type": "application/json"},
            json=body,
            timeout=180,
        )
    except httpx.HTTPError:
        raise AppLinkError("network", "Couldn't reach the wellness function.") from None
    if resp.status_code != 200:
        raise AppLinkError("api_error", f"The wellness function returned {resp.status_code}.")
    return resp.json()
