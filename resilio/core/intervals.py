"""Read wellness data from Intervals.icu into data/wellness/sources/intervals/. Read-only."""
from __future__ import annotations

import os
from datetime import date, datetime, timedelta, timezone
from typing import Optional

import requests

from resilio.core import wellness_store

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
    try:
        rows = response.json()
    except ValueError:
        raise IntervalsError("network", "Intervals.icu returned a response that is not JSON.") from None
    if not isinstance(rows, list):
        raise IntervalsError("network", "Intervals.icu returned an unexpected response.")
    return rows


def normalize_rows(rows: list[dict], fetched_at: str) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        values = {f: row[f] for f in KEPT_FIELDS if row.get(f) is not None}
        if values:
            out[str(row.get("id"))] = {"wellness": {"fetched_at": fetched_at, "values": values}}
    return out


def sync_wellness(today: Optional[date] = None, full: bool = False) -> dict:
    today = today or date.today()
    first_run = not wellness_store.source_dir("intervals").exists()
    span = FULL_DAYS if full or first_run else RECENT_DAYS
    oldest = today - timedelta(days=span)
    rows = _fetch(oldest, today)
    days = normalize_rows(rows, datetime.now(timezone.utc).isoformat())
    if days:
        wellness_store.upsert_source("intervals", days)
    return {"days": len(rows), "oldest": oldest.isoformat(), "newest": today.isoformat()}
