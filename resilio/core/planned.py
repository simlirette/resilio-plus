"""What the current plan says about a session that was done: intervals or not, and its planned running minutes.

The plan file holds only the current plan, so what is found here is stored with the session."""

from __future__ import annotations

from typing import Any, Optional

import yaml

from resilio.core.paths import current_plan_path
from resilio.core.repository import RepositoryIO
from resilio.schemas.activity import NormalizedActivity

RUNS = {"run", "trail_run", "treadmill_run", "track_run"}


def planned_items(repo: RepositoryIO, group: str) -> list[dict[str, Any]]:
    """``workouts`` or ``hyrox_sessions`` of every week of the current plan; empty without a readable plan."""
    path = repo.resolve_path(current_plan_path())
    if not path.exists():
        return []
    try:
        plan = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    except yaml.YAMLError:
        return []
    return [x for w in plan.get("weeks") or [] for x in w.get(group) or [] if isinstance(x, dict)]


def planned_interval_run(activity: NormalizedActivity, repo: RepositoryIO) -> bool:
    """True for a run on a day the plan has intervals."""
    return activity.sport_type in RUNS and any(
        w.get("workout_type") == "intervals" and str(w.get("date"))[:10] == activity.date.isoformat()
        for w in planned_items(repo, "workouts"))
