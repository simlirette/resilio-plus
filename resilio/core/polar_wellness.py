"""Polar AccessLink sleep, Nightly Recharge, daily activity -> raw wellness records (data/wellness/sources/polar/)."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable, Optional

from resilio.core import polar, wellness_store

#: Set from the probe (Task 2): days to add to Polar's `date` to get the local wake-up date.
DATE_SHIFT_DAYS = 0

SLEEP_FIELDS = {
    "light_sleep": "lightSecs",
    "deep_sleep": "deepSecs",
    "rem_sleep": "remSecs",
    "sleep_score": "sleepScore",
    "total_interruption_duration": "interruptionSecs",
}
RECHARGE_FIELDS = {
    "heart_rate_variability_avg": "hrv",
    "heart_rate_avg": "avgSleepingHR",
    "breathing_rate_avg": "breathingRate",
    "ans_charge": "ansCharge",
    "nightly_recharge_status": "rechargeStatus",
}
STAGES = ("light_sleep", "deep_sleep", "rem_sleep")


def day_key(row: dict) -> Optional[str]:
    try:
        day = date.fromisoformat(str(row.get("date"))[:10])
    except ValueError:
        return None
    return (day + timedelta(days=DATE_SHIFT_DAYS)).isoformat()


def _pick(row: dict, mapping: dict[str, str]) -> dict[str, Any]:
    return {dst: row[src] for src, dst in mapping.items() if row.get(src) is not None}


def normalize_nights(rows: list[dict], fetched_at: str) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for row in rows:
        day = day_key(row)
        if not day:
            continue
        values = _pick(row, SLEEP_FIELDS)
        stages = [row.get(k) for k in STAGES]
        if all(isinstance(s, (int, float)) and not isinstance(s, bool) for s in stages):
            values["sleepSecs"] = sum(stages)
        if values:
            out[day] = {"sleep": {"id": f"sleep:{row.get('date')}", "fetched_at": fetched_at,
                                  "device": row.get("device_id"), "values": values}}
    return out


def normalize_recharges(rows: list[dict], fetched_at: str) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for row in rows:
        day = day_key(row)
        if not day:
            continue
        values = _pick(row, RECHARGE_FIELDS)
        if values:
            out[day] = {"nightly_recharge": {"id": f"recharge:{row.get('date')}", "fetched_at": fetched_at,
                                             "values": values}}
    return out


ACTIVITY_FIELDS = {"steps": "steps", "active_calories": "activeKcal"}


def normalize_activities(rows: list[dict], fetched_at: str) -> dict[str, dict]:
    """Daily activity: keyed by the local calendar date of `start_time` (no wake-up shift).

    Polar's /users/activities returns a bare list with no `date` field (checked 2026-12-07).
    """
    out: dict[str, dict] = {}
    for row in rows:
        try:
            day = date.fromisoformat(str(row.get("start_time"))[:10]).isoformat()
        except ValueError:
            continue
        values = _pick(row, ACTIVITY_FIELDS)
        if values:
            out[day] = {"activity": {"id": f"activity:{day}", "fetched_at": fetched_at, "values": values}}
    return out


def _list(path: str, key: Optional[str]) -> list[dict]:
    """Rows of a list resource. key=None: the endpoint returns a bare JSON list."""
    data = polar.get(path)
    if data is None:
        return []
    if key is None:
        rows = data if isinstance(data, list) else None
    else:
        rows = data.get(key) if isinstance(data, dict) else None
    if not isinstance(rows, list):
        raise polar.PolarError("schema", f"Polar returned an unexpected shape for {path}.")
    return [r for r in rows if isinstance(r, dict)]


#: (path, list key or None for a bare list, normaliser).
RESOURCES: list[tuple[str, Optional[str], Callable[[list[dict], str], dict[str, dict]]]] = [
    ("/users/sleep", "nights", normalize_nights),
    ("/users/nightly-recharge", "recharges", normalize_recharges),
    ("/users/activities", None, normalize_activities),
]


def sync_polar(now: Optional[datetime] = None) -> dict:
    fetched_at = (now or datetime.now(timezone.utc)).isoformat()
    fetched = [(normalize, _list(path, key)) for path, key, normalize in RESOURCES]
    days: dict[str, dict] = {}
    for normalize, rows in fetched:
        for day, groups in normalize(rows, fetched_at).items():
            days.setdefault(day, {}).update(groups)
    if days:
        wellness_store.upsert_source("polar", days)
    return {"days": len(days), "oldest": min(days) if days else None, "newest": max(days) if days else None}
