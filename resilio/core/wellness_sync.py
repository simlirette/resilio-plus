"""Sync Polar + Intervals.icu raw wellness, then rebuild the resolved view."""
from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Optional

import yaml

from resilio.core import intervals, polar_wellness, wellness_store
from resilio.core.config import get_repo_root
from resilio.core.intervals import IntervalsError
from resilio.core.polar import PolarError
from resilio.core.wellness_resolve import BOUNDS, DEFAULT_PRIORITY, SOURCES, load_priority, resolve

#: Warn before Polar's ~28-day API window drops nights that were never fetched.
STALE_DAYS = 21


def _settings() -> dict:
    path = get_repo_root() / "config" / "settings.yaml"
    if not path.exists():
        return {}
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    except (OSError, UnicodeDecodeError) as exc:
        raise yaml.YAMLError(type(exc).__name__) from None
    return data if isinstance(data, dict) else {}


def _priority() -> tuple[dict[str, list[str]], Optional[str]]:
    """Priority from settings, or the defaults plus a warning when the settings are invalid."""
    try:
        return load_priority(_settings()), None
    except yaml.YAMLError:
        warning = "config/settings.yaml is not valid YAML; default wellness priority used"
        return {field: list(order) for field, order in DEFAULT_PRIORITY.items()}, warning
    except ValueError as exc:
        warning = f"wellness.source_priority in config/settings.yaml is invalid: {exc}; defaults used"
        return {field: list(order) for field, order in DEFAULT_PRIORITY.items()}, warning


def _rebuild(priority: dict[str, list[str]]) -> int:
    wellness_store.migrate_legacy()
    raw = {name: wellness_store.read_source(name) for name in SOURCES}
    resolved = resolve(raw, priority, BOUNDS)
    wellness_store.write_resolved(resolved)
    return len(resolved)


def rebuild() -> tuple[int, list[str]]:
    """Rebuild the view; returns (days, warnings) so callers can surface a bad priority config."""
    priority, warning = _priority()
    return _rebuild(priority), ([warning] if warning else [])


def stale_warnings(state: dict, now: datetime) -> list[str]:
    last = (((state.get("sources") or {}).get("polar") or {}).get("last_success_at"))
    if not last:
        return []
    age = (now - datetime.fromisoformat(last)).days
    if age > STALE_DAYS:
        return [f"Polar last synced {age} days ago; nights older than ~28 days drop out of Polar's API."]
    return []


def sync_all(today: Optional[date] = None, full: bool = False, now: Optional[datetime] = None) -> dict:
    now = now or datetime.now(timezone.utc)
    wellness_store.migrate_legacy()
    runs = (
        ("polar", lambda: polar_wellness.sync_polar(now=now)),
        ("intervals", lambda: intervals.sync_wellness(today=today, full=full)),
    )
    sources: dict[str, dict] = {}
    for name, run in runs:
        try:
            sources[name] = {"ok": True, **run()}
            wellness_store.record_sync(name, ok=True, now=now)
        except (PolarError, IntervalsError) as exc:
            sources[name] = {"ok": False, "error_type": exc.error_type, "message": exc.message}
            wellness_store.record_sync(name, ok=False, error=f"{exc.error_type}: {exc.message}", now=now)
        except Exception as exc:  # noqa: BLE001 - keep the report well-formed; only the class name is safe to show
            label = type(exc).__name__
            sources[name] = {"ok": False, "error_type": "internal", "message": label}
            wellness_store.record_sync(name, ok=False, error=f"internal: {label}", now=now)
    priority, bad_priority = _priority()
    warnings = stale_warnings(wellness_store.read_state(), now)
    days: Optional[int]
    try:
        days = _rebuild(priority)
    except Exception as exc:  # noqa: BLE001 - sources are already stored; only the class name is safe to show
        days = None
        warnings.append(f"Combined wellness view not rebuilt ({type(exc).__name__}); run `resilio wellness rebuild`.")
    if bad_priority:
        warnings.append(bad_priority)
    return {
        "ok": any(s["ok"] for s in sources.values()),
        "sources": sources,
        "resolved_days": days,
        "warnings": warnings,
    }
