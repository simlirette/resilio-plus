"""Run the read-only syncs behind the dashboard's Sync now button."""
from __future__ import annotations

import json
import logging
import os
import time
from pathlib import Path
from typing import Callable, Optional

from resilio.api.lifting import is_lift_error, sync_lifting
from resilio.api.sync import sync_strava
from resilio.core import wellness_sync
from resilio.dashboard.loaders import data_dir

logger = logging.getLogger(__name__)
STALE_LOCK_SECONDS = 1800
RATE_LIMITED = "Rate limited. Try again in 15 minutes."


class SyncRunning(Exception):
    """Another dashboard sync is in progress."""


def lock_path() -> Path:
    return data_dir() / "state" / "dashboard_sync.lock"


def _acquire(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and time.time() - path.stat().st_mtime > STALE_LOCK_SECONDS:
        path.unlink(missing_ok=True)
    try:
        os.close(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
    except FileExistsError:
        raise SyncRunning from None


def _strava() -> Optional[str]:
    report = sync_strava()
    if getattr(report, "rate_limited", False):
        return RATE_LIMITED
    if hasattr(report, "error_type"):
        return RATE_LIMITED if report.error_type == "rate_limit" else "Last sync failed"
    phase = getattr(getattr(report, "phase", None), "value", None)
    if phase == "failed" or getattr(report, "activities_failed", 0):
        return "Last sync failed"
    return None


def _hevy() -> Optional[str]:
    report = sync_lifting()
    if is_lift_error(report):
        return RATE_LIMITED if report.error_type == "rate_limit" else "Last sync failed"
    return None


def _wellness() -> Optional[str]:
    # Mirror of the cloud wellness (Polar + Intervals.icu); the Edge Function does the fetching.
    report = wellness_sync.sync_all()
    if report.get("ok"):
        return None
    # A missing app link is shown as Not connected, not as a failed sync.
    return None if report.get("error_type") == "config" else (report.get("message") or "Last sync failed")


def _attempt(name: str, step: Callable[[], Optional[str]]) -> dict:
    try:
        error = step()
    except Exception:
        # Exception text can hold tokens, so it never reaches the log or the UI.
        logger.warning("Dashboard sync failed for %s", name)
        error = "Last sync failed"
    return {"ok": error is None, "error": error}


def run_sync() -> dict:
    path = lock_path()
    _acquire(path)
    try:
        results = {
            "Strava": _attempt("Strava", _strava),
            "Hevy": _attempt("Hevy", _hevy),
            "Intervals.icu": _attempt("Intervals.icu", _wellness),
        }
        state = data_dir() / "state" / "dashboard_sync.json"
        state.write_text(json.dumps({"results": results}), encoding="utf-8")
        return results
    finally:
        path.unlink(missing_ok=True)
