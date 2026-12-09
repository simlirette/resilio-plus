"""Files under data/wellness/: raw per source, resolved view, sync state, legacy migration.

sources/<source>/YYYY-MM.yaml  {source, days: {day: {group: {id?, fetched_at, device?, values}}}}
YYYY-MM.yaml                   {view: resolved, days: {day: {field: value, _src, _rejected}}}
sync_state.yaml                {last_sync_at, sources: {name: {last_attempt_at, last_success_at, last_error}}}
"""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import yaml

from resilio.core.config import get_repo_root

VIEW_MARK = "resolved"


def wellness_dir() -> Path:
    return get_repo_root() / "data" / "wellness"


def source_dir(source: str) -> Path:
    return wellness_dir() / "sources" / source


def _load(path: Path) -> dict:
    if not path.exists():
        return {}
    return yaml.safe_load(path.read_text(encoding="utf-8")) or {}


def _dump(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(yaml.safe_dump(data, sort_keys=True), encoding="utf-8")
    tmp.replace(path)


def _by_month(days: dict[str, Any]) -> dict[str, dict[str, Any]]:
    months: dict[str, dict[str, Any]] = {}
    for day, value in days.items():
        months.setdefault(str(day)[:7], {})[str(day)] = value
    return months


def read_source(source: str) -> dict[str, dict]:
    days: dict[str, dict] = {}
    folder = source_dir(source)
    if folder.exists():
        for path in sorted(folder.glob("[0-9]*.yaml")):
            for day, groups in (_load(path).get("days") or {}).items():
                days[str(day)] = groups or {}
    return days


def upsert_source(source: str, days: dict[str, dict]) -> None:
    for month, new in _by_month(days).items():
        path = source_dir(source) / f"{month}.yaml"
        current = _load(path).get("days") or {}
        for day, groups in new.items():
            merged = dict(current.get(day) or {})
            merged.update(groups)
            current[day] = merged
        _dump(path, {"source": source, "days": current})


def write_resolved(days: dict[str, dict]) -> None:
    months = _by_month(days)
    folder = wellness_dir()
    for month in months:
        target = folder / f"{month}.yaml"
        if target.exists() and _load(target).get("view") != VIEW_MARK:
            raise RuntimeError(f"{target.name} is an unmigrated legacy wellness file; run migrate_legacy() first")
    if folder.exists():
        for path in folder.glob("[0-9]*.yaml"):
            if path.stem not in months and _load(path).get("view") == VIEW_MARK:
                path.unlink()
    for month, rows in months.items():
        _dump(folder / f"{month}.yaml", {"view": VIEW_MARK, "days": rows})


def read_resolved() -> dict[str, dict]:
    """Days of the resolved view files (view: resolved); legacy month files are ignored."""
    days: dict[str, dict] = {}
    folder = wellness_dir()
    if folder.exists():
        for path in sorted(folder.glob("[0-9]*.yaml")):
            data = _load(path)
            if data.get("view") == VIEW_MARK:
                days.update({str(d): v or {} for d, v in (data.get("days") or {}).items()})
    return days


def read_state() -> dict:
    return _load(wellness_dir() / "sync_state.yaml")


def record_sync(source: str, ok: bool, error: Optional[str] = None, now: Optional[datetime] = None) -> None:
    stamp = (now or datetime.now(timezone.utc)).isoformat()
    state = read_state()
    entry = dict((state.get("sources") or {}).get(source) or {})
    entry["last_attempt_at"] = stamp
    if ok:
        entry["last_success_at"] = stamp
        entry["last_error"] = None
        state["last_sync_at"] = stamp
    else:
        entry["last_error"] = error
    state.setdefault("sources", {})[source] = entry
    _dump(wellness_dir() / "sync_state.yaml", state)


def migrate_legacy() -> int:
    """Move pre-Polar month files (Intervals rows, no view marker) into sources/intervals/."""
    moved = 0
    folder = wellness_dir()
    if not folder.exists():
        return 0
    for path in sorted(folder.glob("[0-9]*.yaml")):
        data = _load(path)
        if data.get("view") == VIEW_MARK:
            continue
        existing = read_source("intervals")
        days = {
            str(day): {"wellness": {"fetched_at": None, "values": dict(values)}}
            for day, values in (data.get("days") or {}).items()
            if values and str(day) not in existing
        }
        if days:
            upsert_source("intervals", days)
        path.unlink()
        moved += 1
    return moved


def replace_source(source: str, days: dict[str, dict]) -> None:
    """Rewrite a source's month files from a complete set of days (the cloud mirror)."""
    months = _by_month(days)
    folder = source_dir(source)
    if folder.exists():
        for path in folder.glob("[0-9]*.yaml"):
            if path.stem not in months:
                path.unlink()
    for month, rows in months.items():
        _dump(folder / f"{month}.yaml", {"source": source, "days": rows})


def write_state(state: dict) -> None:
    _dump(wellness_dir() / "sync_state.yaml", state)
