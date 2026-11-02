"""Read wellness data from Intervals.icu into data/wellness/. Read-only."""
from __future__ import annotations

import os
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

import requests
import yaml

from resilio.core.config import get_repo_root

BASE_URL = "https://intervals.icu/api/v1"
#: Intervals.icu authenticates with this literal username and the key as password.
BASIC_USER = "API_KEY"
KEPT_FIELDS = ("restingHR", "hrv", "sleepSecs", "sleepScore", "avgSleepingHR", "vo2max", "steps")
FULL_DAYS = 365
RECENT_DAYS = 14


class IntervalsError(Exception):
    """A failed Intervals.icu request. Messages never contain credentials."""

    def __init__(self, error_type: str, message: str) -> None:
        super().__init__(message)
        self.error_type = error_type
        self.message = message


def _wellness_dir() -> Path:
    return get_repo_root() / "data" / "wellness"


def _credentials() -> tuple[str, str]:
    key = (os.environ.get("INTERVALS_ICU_API_KEY") or "").strip()
    athlete = (os.environ.get("INTERVALS_ICU_ATHLETE_ID") or "").strip()
    if not key or not athlete:
        raise IntervalsError(
            "config", "Set INTERVALS_ICU_API_KEY and INTERVALS_ICU_ATHLETE_ID as environment variables."
        )
    return key, athlete


def _fetch(oldest: date, newest: date) -> list[dict]:
    key, athlete = _credentials()
    try:
        response = requests.get(
            f"{BASE_URL}/athlete/{athlete}/wellness",
            params={"oldest": oldest.isoformat(), "newest": newest.isoformat()},
            auth=(BASIC_USER, key),
            timeout=30,
        )
    except requests.RequestException:
        raise IntervalsError("network", "Couldn't reach Intervals.icu.") from None
    if response.status_code in (401, 403):
        raise IntervalsError("auth", "Intervals.icu rejected the API key.")
    if response.status_code == 429:
        raise IntervalsError("rate_limit", "Rate limited. Try again in 15 minutes.")
    if response.status_code != 200:
        raise IntervalsError("network", f"Intervals.icu returned {response.status_code}.")
    rows = response.json()
    if not isinstance(rows, list):
        raise IntervalsError("network", "Intervals.icu returned an unexpected response.")
    return rows


def _dump(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(yaml.safe_dump(data, sort_keys=True), encoding="utf-8")
    tmp.replace(path)


def _store(rows: list[dict]) -> None:
    months: dict[str, dict[str, dict]] = {}
    for row in rows:
        day = str(row.get("id"))
        kept = {f: row[f] for f in KEPT_FIELDS if row.get(f) is not None}
        months.setdefault(day[:7], {})[day] = kept
    for month, days in months.items():
        path = _wellness_dir() / f"{month}.yaml"
        existing = yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else {}
        merged = (existing or {}).get("days") or {}
        merged.update(days)
        _dump(path, {"days": merged})


def sync_wellness(today: Optional[date] = None, full: bool = False) -> dict:
    today = today or date.today()
    first_run = not (_wellness_dir() / "sync_state.yaml").exists()
    span = FULL_DAYS if full or first_run else RECENT_DAYS
    oldest = today - timedelta(days=span)
    rows = _fetch(oldest, today)
    _store(rows)
    _dump(_wellness_dir() / "sync_state.yaml",
          {"last_sync_at": datetime.now(timezone.utc).isoformat()})
    return {"days": len(rows), "oldest": oldest.isoformat(), "newest": today.isoformat()}
