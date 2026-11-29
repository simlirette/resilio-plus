"""Read the coach's data directory. This module never writes."""
from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Any, Optional

import yaml

from resilio.core.config import get_repo_root


class DataFileError(Exception):
    """A data file exists but cannot be parsed."""

    def __init__(self, path: str) -> None:
        super().__init__(f"Couldn't read {path}")
        self.path = path


def data_dir() -> Path:
    return get_repo_root() / "data"


def _relative(path: Path) -> str:
    return path.relative_to(get_repo_root()).as_posix()


def _read_yaml(path: Path) -> Optional[Any]:
    if not path.exists():
        return None
    try:
        return yaml.safe_load(path.read_text(encoding="utf-8"))
    except (yaml.YAMLError, UnicodeDecodeError) as exc:
        raise DataFileError(_relative(path)) from exc


def load_plan() -> Optional[dict]:
    return _read_yaml(data_dir() / "plans" / "current_plan.yaml")


def load_profile() -> dict:
    return _read_yaml(data_dir() / "athlete" / "profile.yaml") or {}


def load_training_history() -> dict:
    return _read_yaml(data_dir() / "athlete" / "training_history.yaml") or {}


def load_hevy_state() -> dict:
    return _read_yaml(data_dir() / "lifting" / "sync_state.yaml") or {}


def load_wellness_state() -> dict:
    return _read_yaml(data_dir() / "wellness" / "sync_state.yaml") or {}


def load_program() -> dict:
    path = data_dir() / "lifting" / "program.json"
    if not path.exists():
        return {"sessions": []}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise DataFileError(_relative(path)) from exc


def load_activities() -> list[dict]:
    root = data_dir() / "activities"
    rows = [_read_yaml(p) for p in root.rglob("*.yaml")] if root.exists() else []
    return sorted((r for r in rows if r), key=lambda a: str(a["date"]))


def load_daily_metrics(since: Optional[date] = None) -> list[dict]:
    root = data_dir() / "metrics" / "daily"
    rows = []
    if root.exists():
        for path in root.rglob("*.yaml"):
            if since and path.stem < since.isoformat():
                continue
            row = _read_yaml(path)
            if row:
                rows.append(row)
    return sorted(rows, key=lambda r: str(r["date"]))


def load_wellness_series(field: str) -> list[tuple[date, float]]:
    root = data_dir() / "wellness"
    out: list[tuple[date, float]] = []
    if root.exists():
        for path in root.glob("[0-9]*.yaml"):
            days = (_read_yaml(path) or {}).get("days") or {}
            for day, values in days.items():
                value = (values or {}).get(field)
                if value is not None:
                    out.append((date.fromisoformat(str(day)), float(value)))
    return sorted(out)


def scan_malformed() -> list[str]:
    root = data_dir()
    bad = []
    for folder in ("athlete", "plans", "activities", "metrics", "lifting", "wellness"):
        for path in sorted((root / folder).rglob("*.yaml")) if (root / folder).exists() else []:
            try:
                _read_yaml(path)
            except DataFileError as exc:
                bad.append(exc.path)
    return bad
