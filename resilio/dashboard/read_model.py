"""Build the data each dashboard page shows. Nothing here writes or coaches."""
from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any, Callable, Optional

import yaml

from resilio.core.vdot import calculate_race_equivalents, parse_time_string
from resilio.dashboard import loaders, scores, sessions
from resilio.schemas.vdot import RaceDistance

READ_ERROR = {"error": "Couldn't read this data"}
# ValueError covers pydantic validation errors from the Hevy store.
BAD_DATA = (loaders.DataFileError, yaml.YAMLError, ValueError, KeyError, TypeError)


def section(build: Callable[[], Any]) -> Any:
    try:
        return build()
    except BAD_DATA:
        return dict(READ_ERROR)


def _safe(build: Callable[[], Any], default: Any) -> Any:
    try:
        return build()
    except BAD_DATA:
        return default


def _d(value: Any) -> date:
    return date.fromisoformat(str(value)[:10])


def _ten_k_seconds(distance: str, time_text: str) -> int:
    result = calculate_race_equivalents(RaceDistance(distance), parse_time_string(time_text))
    predictions = result.predictions
    text = predictions.get("10k") or predictions[RaceDistance.TEN_K]
    return parse_time_string(text)


def _goal(profile: dict, plan: Optional[dict], today: date) -> Optional[dict]:
    goal = profile.get("goal") or {}
    if not goal.get("target_time") or not goal.get("target_date"):
        return None
    target_seconds = parse_time_string(goal["target_time"])
    target_date = _d(goal["target_date"])
    minutes, seconds = divmod(target_seconds, 60)
    bests = sorted(
        (
            {"date": _d(v["date"]), "seconds": _ten_k_seconds(k, v["time"])}
            for k, v in (profile.get("personal_bests") or {}).items()
        ),
        key=lambda r: r["date"],
    )
    start = _d(plan["start_date"]) if plan else today
    recent = [b for b in bests if b["date"] >= start - timedelta(days=60)] or bests[-1:]
    estimate = [{"date": b["date"].isoformat(), "seconds": b["seconds"]} for b in recent]
    now_seconds = estimate[-1]["seconds"] if estimate else None
    if estimate:
        estimate.append({"date": today.isoformat(), "seconds": now_seconds})
    at_start = next((b["seconds"] for b in reversed(bests) if b["date"] <= start), now_seconds)
    return {
        "title": f"{str(goal.get('type', '')).upper()} in {minutes}:{seconds:02d}",
        "target_seconds": target_seconds,
        "target_date": target_date.isoformat(),
        "days_left": (target_date - today).days,
        "now_seconds": now_seconds,
        "estimate": estimate,
        "needed": {
            "from": {"date": start.isoformat(), "seconds": at_start},
            "to": {"date": target_date.isoformat(), "seconds": target_seconds},
        },
    }


def _today_rings(today: date) -> list[dict]:
    rows = loaders.load_daily_metrics()
    latest = rows[-1] if rows else {}
    load = latest.get("ctl_atl") or {}
    fitness, fatigue, form = load.get("ctl"), load.get("atl"), load.get("tsb")
    change = load.get("ctl_change_7d")
    activities = loaders.load_activities()
    rings = [
        scores.ring("Fitness", f"{fitness:.1f}" if fitness is not None else "—",
                    scores.fitness_score(change) if change is not None else None),
        scores.ring("Fatigue", f"{fatigue:.1f}" if fatigue is not None else "—",
                    scores.fatigue_score(fatigue / fitness) if fitness and fatigue is not None else None),
        scores.ring("Form", f"{form:+.1f}" if form is not None else "—",
                    scores.form_score(form) if form is not None else None),
    ]
    if activities:
        last = _d(activities[-1]["date"])
        rings.append(scores.ring("Last activity", scores.short_date(last),
                                 scores.last_activity_score((today - last).days)))
    else:
        rings.append(scores.ring("Last activity", "Waiting for data", None))
    return rings


def _week_for(plan: Optional[dict], day: date) -> Optional[dict]:
    for week in (plan or {}).get("weeks") or []:
        if _d(week["start_date"]) <= day <= _d(week["end_date"]):
            return week
    return None


def _day_item(entry: dict) -> dict:
    planned = entry["plan"]
    if not planned:
        return {"label": entry["title"], "detail": "Not in plan"}
    if entry["kind"] == "run":
        return {"label": entry["title"], "detail": f"{planned.get('distance_km'):g} km"}
    return {"label": entry["title"], "detail": planned.get("time_of_day") or ""}


def _week(plan: Optional[dict], by_day: dict, today: date) -> Optional[dict]:
    week = _week_for(plan, today)
    if not week:
        return None
    monday = _d(week["start_date"])
    days = []
    for offset in range(7):
        day = monday + timedelta(days=offset)
        items = [_day_item(e) for e in by_day.get(day.isoformat(), [])]
        days.append({"date": day.isoformat(), "is_today": day == today, "items": items})
    return {"number": week["week_number"], "total": len(plan["weeks"]),
            "phase": week["phase"], "km": week["target_volume_km"], "days": days}


def _updated_at() -> Optional[str]:
    return loaders.load_training_history().get("last_strava_sync_at")


def _steps(today: date) -> list[dict]:
    values = dict(loaders.load_wellness_series("steps"))
    days = [today - timedelta(days=6 - i) for i in range(7)]
    return [{"date": d.isoformat(), "steps": round(values[d]) if d in values else None} for d in days]


def today_page(today: date) -> dict:
    plan = section(loaders.load_plan)
    plan_ok = plan if isinstance(plan, dict) and "error" not in plan else None
    activities = section(loaders.load_activities)
    acts = activities if isinstance(activities, list) else []
    by_day = sessions.entries_by_day(plan_ok, acts, today)
    entries = by_day.get(today.isoformat(), [])
    return {
        "date": today.isoformat(),
        "plan_missing": plan_ok is None,
        "session": {"label": sessions.day_verdict(entries),
                    "next": sessions.next_session(plan_ok, today)},
        "steps": section(lambda: _steps(today)),
        "goal": section(lambda: _goal(loaders.load_profile(), plan_ok, today)),
        "rings": section(lambda: _today_rings(today)),
        "week": _week(plan_ok, by_day, today),
        "updated_at": section(_updated_at),
    }
