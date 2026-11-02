"""Build the data each dashboard page shows. Nothing here writes or coaches."""
from __future__ import annotations

import json
import os
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable, Optional

import yaml

from resilio.api.lifting import get_lift_volume, is_lift_error
from resilio.core.lifting.analysis import e1rm
from resilio.core.lifting.catalog import HEVY_TO_GROUP
from resilio.core.lifting.store import LiftingStore
from resilio.core.vdot import (
    calculate_race_equivalents,
    calculate_training_paces,
    parse_time_string,
)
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


GROUP_ORDER = ["Warm-up", "Chest", "Back", "Shoulders", "Biceps", "Triceps", "Forearms",
               "Core", "Quads", "Hamstrings", "Glutes", "Calves", "Full body", "Other"]
_RECOVERY_NOTE = re.compile(r"\s*\(.*\)")


def _scheme(sets: Any, reps: Any) -> str:
    if isinstance(reps, list):
        reps = reps[0] if reps[0] == reps[1] else f"{reps[0]}–{reps[1]}"
    return f"{sets} × {reps}"


def _duration(minutes: float) -> str:
    return f"{round(minutes * 60)} s" if minutes < 1 else f"{minutes:g} min"


def _entry_detail(entry: dict) -> dict:
    rows: list[dict] = []
    exercises: list[dict] = []
    planned, activity = entry["plan"], entry["activity"]
    if planned and entry["kind"] == "run":
        rows += [
            {"label": "Planned", "value": f"{planned.get('distance_km'):g} km"},
            {"label": "Pace", "value": f"{planned.get('pace_range')}/km"},
            {"label": "Effort", "value": f"RPE {planned.get('target_rpe')}"},
        ]
        if planned.get("warmup_km"):
            rows.append({"label": "Warm-up", "value": f"{planned['warmup_km']:g} km"})
        for block in planned.get("intervals") or []:
            rows.append({"label": "Main set",
                         "value": f"{block['repetitions']} × {_duration(block['duration_minutes'])} at {block['pace']}"})
            rows.append({"label": "Recovery",
                         "value": _RECOVERY_NOTE.sub("", block.get("recovery") or "")})
        if planned.get("cooldown_km"):
            rows.append({"label": "Cool-down", "value": f"{planned['cooldown_km']:g} km"})
    if planned and entry["kind"] == "lift":
        if planned.get("time_of_day"):
            rows.append({"label": "Time", "value": planned["time_of_day"]})
        for item in planned.get("exercises") or []:
            reps = item.get("rep_range") or item.get("reps")
            if reps:
                exercises.append({"title": item.get("title"), "scheme": _scheme(item.get("sets"), reps)})
    if activity:
        if activity.get("distance_km"):
            rows.append({"label": "Logged", "value": f"{float(activity['distance_km']):.1f} km"})
        if activity.get("duration_minutes"):
            rows.append({"label": "Duration", "value": f"{activity['duration_minutes']} min"})
        if activity.get("average_hr"):
            rows.append({"label": "Avg HR", "value": f"{round(activity['average_hr'])} bpm"})
        source = activity.get("source") or ""
        rows.append({"label": "Source", "value": source.capitalize()})
    return {"rows": rows, "exercises": exercises}


def calendar_page(month: str, today: date) -> dict:
    try:
        first = datetime.strptime(month, "%Y-%m").date()
    except ValueError:
        return {"error": "Invalid month"}
    plan = section(loaders.load_plan)
    plan_ok = plan if isinstance(plan, dict) and "error" not in plan else None
    activities = section(loaders.load_activities)
    acts = activities if isinstance(activities, list) else []
    by_day = sessions.entries_by_day(plan_ok, acts, today)
    plan_weeks = {str(w["start_date"]): w for w in (plan_ok or {}).get("weeks") or []}

    cursor = first - timedelta(days=first.weekday())
    weeks = []
    while cursor.year < first.year or (cursor.year == first.year and cursor.month <= first.month):
        planned = plan_weeks.get(cursor.isoformat())
        days = []
        for offset in range(7):
            day = cursor + timedelta(days=offset)
            entries = [
                {"state": e["state"], "label": e["label"], "title": e["title"], "detail": _entry_detail(e)}
                for e in by_day.get(day.isoformat(), [])
            ]
            days.append({"date": day.isoformat(), "in_month": day.month == first.month, "entries": entries})
        weeks.append({
            "plan": {"number": planned["week_number"], "km": planned["target_volume_km"]} if planned else None,
            "days": days,
        })
        cursor += timedelta(days=7)

    bounds = {"first": month, "last": month}
    if plan_ok:
        bounds = {"first": str(plan_ok["start_date"])[:7], "last": str(plan_ok["end_date"])[:7]}
    week_meta = {
        str(w["start_date"]): {"end": str(w["end_date"]), "number": w["week_number"],
                               "total": len(plan_ok["weeks"]), "phase": w["phase"],
                               "km": w["target_volume_km"]}
        for w in (plan_ok or {}).get("weeks") or []
    }
    return {"month": month, "today": today.isoformat(), "range": bounds, "weeks": weeks, "week_meta": week_meta}


def _logged_run_km(acts: list[dict]) -> dict[str, float]:
    totals: dict[str, float] = {}
    for activity in acts:
        if activity.get("sport_type") == "run":
            day = _d(activity["date"])
            monday = (day - timedelta(days=day.weekday())).isoformat()
            totals[monday] = round(totals.get(monday, 0.0) + (activity.get("distance_km") or 0.0), 1)
    return totals


def _pace_text(seconds: int) -> str:
    minutes, rest = divmod(int(seconds), 60)
    return f"{minutes}:{rest:02d}"


def _paces(plan: dict, profile: dict) -> dict:
    vdot = int(plan.get("current_vdot") or profile.get("vdot"))
    paces = calculate_training_paces(vdot).model_dump()
    names = [("Easy", "easy_pace_range"), ("Marathon", "marathon_pace_range"),
             ("Threshold", "threshold_pace_range"), ("Interval", "interval_pace_range"),
             ("Repetition", "repetition_pace_range")]
    rows = [{"name": name, "pace": f"{_pace_text(paces[key][0])}–{_pace_text(paces[key][1])}", "goal": False}
            for name, key in names]
    goal = profile.get("goal") or {}
    distance_km = {"5k": 5, "10k": 10, "half_marathon": 21.0975, "marathon": 42.195}.get(goal.get("type"))
    if distance_km and goal.get("target_time"):
        pace = round(parse_time_string(goal["target_time"]) / distance_km)
        rows.append({"name": f"Goal {str(goal['type']).upper()} pace", "pace": _pace_text(pace), "goal": True})
    return {"vdot": vdot, "rows": rows}


def _muscle_group(exercise: dict, templates: dict) -> str:
    if exercise.get("title") in ("Warm Up", "Stretching"):
        return "Warm-up"
    template = templates.get(exercise.get("exercise_template_id"))
    primary = getattr(template, "primary_muscle_group", None)
    if primary == "forearms":
        return "Forearms"
    if primary == "full_body":
        return "Full body"
    group = HEVY_TO_GROUP.get(primary)
    return group.capitalize() if group else "Other"


def _program() -> list[dict]:
    templates = LiftingStore().load_templates()
    out = []
    for session in loaders.load_program().get("sessions") or []:
        grouped: dict[str, list[str]] = {}
        for exercise in session.get("exercises") or []:
            grouped.setdefault(_muscle_group(exercise, templates), []).append(exercise.get("title"))
        out.append({
            "name": sessions.clean_name(session.get("name") or session.get("title")),
            "exercise_count": len(session.get("exercises") or []),
            "groups": [{"group": g, "exercises": grouped[g]} for g in GROUP_ORDER if g in grouped],
        })
    return out


def plan_page(today: date) -> dict:
    plan = section(loaders.load_plan)
    if plan is None:
        return {"plan_missing": True}
    if "error" in plan:
        return plan
    acts = section(loaders.load_activities)
    logged = _logged_run_km(acts if isinstance(acts, list) else [])
    current = _week_for(plan, today)
    current_number = current["week_number"] if current else None
    goal_day = _d(plan["end_date"])
    weeks = []
    for week in plan["weeks"]:
        number = week["week_number"]
        block = next((b for b in plan.get("lifting_blocks") or []
                      if b["start_week"] <= number <= b["end_week"]), None)
        past = _d(week["end_date"]) < today
        end = min(_d(week["end_date"]), goal_day)
        weeks.append({
            "number": number, "start": str(week["start_date"]), "end": end.isoformat(),
            "phase": str(week["phase"]).capitalize(), "recovery": bool(week.get("is_recovery_week")),
            "planned_km": week["target_volume_km"],
            "logged_km": logged.get(str(week["start_date"]), 0.0) if past else None,
            "lifting": {"focus": str(block["focus"]).capitalize(),
                        "sets": sum(block["weekly_sets"].values())} if block else None,
        })
    phases = [{
        "name": str(p["phase"]).capitalize(),
        "first_week": p["start_week"], "last_week": p["end_week"],
        "weeks": p["end_week"] - p["start_week"] + 1,
        "current": current_number is not None and p["start_week"] <= current_number <= p["end_week"],
    } for p in plan.get("phases") or []]
    return {
        "plan_missing": False, "start": str(plan["start_date"]), "end": goal_day.isoformat(),
        "current_week": current_number, "total_weeks": len(plan["weeks"]), "phases": phases, "weeks": weeks,
        "paces": section(lambda: _paces(plan, loaders.load_profile())),
        "program": section(_program),
    }
