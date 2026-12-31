"""Build the data each dashboard page shows. Nothing here writes or coaches."""
from __future__ import annotations

import json
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable, Optional

import yaml

from resilio.api.lifting import get_lift_volume, is_lift_error
from resilio.core.config import google_calendar_enabled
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
BAD_DATA = (loaders.DataFileError, yaml.YAMLError, ValueError, KeyError, TypeError, AttributeError)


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
        } if at_start is not None else None,
    }


def _today_rings(today: date) -> list[dict]:
    rows = loaders.load_daily_metrics()
    latest = rows[-1] if rows else {}
    load = latest.get("ctl_atl") or {}
    fitness, fatigue, form = load.get("ctl"), load.get("atl"), load.get("tsb")
    change = load.get("ctl_change_7d")
    activities = loaders.load_activities()
    rings = [
        scores.ring("Training base", f"{fitness:.1f}" if fitness is not None else "—",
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
        km = planned.get("distance_km")
        return {"label": entry["title"], "detail": f"{km:g} km" if km else ""}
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
        "week": section(lambda: _week(plan_ok, by_day, today)),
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


def _main_set(block: dict) -> str:
    """Plans store intervals with repetitions or reps, and a duration or a distance."""
    count = block.get("repetitions") or block.get("reps")
    minutes = block.get("duration_minutes")
    size = _duration(minutes) if minutes else block.get("distance")
    text = " × ".join(str(part) for part in (count, size) if part)
    return f"{text} at {block['pace']}" if block.get("pace") else text


def _entry_detail(entry: dict) -> dict:
    rows: list[dict] = []
    exercises: list[dict] = []
    planned, activity = entry["plan"], entry["activity"]
    if planned and entry["kind"] == "run":
        if planned.get("distance_km"):
            rows.append({"label": "Planned", "value": f"{planned['distance_km']:g} km"})
        if planned.get("pace_range"):
            rows.append({"label": "Pace", "value": f"{planned['pace_range']}/km"})
        if planned.get("target_rpe") is not None:
            rows.append({"label": "Effort", "value": f"RPE {planned['target_rpe']}"})
        if planned.get("warmup_km"):
            rows.append({"label": "Warm-up", "value": f"{planned['warmup_km']:g} km"})
        for block in planned.get("intervals") or []:
            rows.append({"label": "Main set", "value": _main_set(block)})
            if block.get("recovery"):
                rows.append({"label": "Recovery", "value": _RECOVERY_NOTE.sub("", block["recovery"])})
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
        if activity.get("sport_type") in sessions.RUN_SPORTS:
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


STRENGTH_LIFTS = [
    "Incline Bench Press (Dumbbell)", "Lat Pulldown (Cable)", "Shoulder Press (Dumbbell)",
    "Low Cable Fly Crossovers", "Overhead Triceps Extension (Cable)", "Seated Lateral Raise (Dumbbell)",
]
SET_ORDER = ["chest", "back", "shoulders", "biceps", "triceps", "core", "quads", "hamstrings", "glutes", "calves"]


def _progress_rings(today: date) -> list[dict]:
    rows = loaders.load_daily_metrics()
    latest = rows[-1] if rows else {}
    readiness = (latest.get("readiness") or {})
    coverage = readiness.get("data_coverage")
    ratio = (latest.get("acwr") or {}).get("acwr")
    return [
        scores.ring("Readiness", "Objective data only" if coverage == "objective_only" else "",
                    readiness.get("score")),
        scores.ring("Load ratio", f"{ratio:.2f}" if ratio is not None else "—",
                    scores.load_ratio_score(ratio) if ratio is not None else None),
        scores.sleep_ring(loaders.load_wellness_series("sleepScore"), today),
        scores.hrv_ring(loaders.load_wellness_series("hrv"), today),
        scores.resting_hr_ring(loaders.load_wellness_series("restingHR"), today),
        scores.vo2max_ring(loaders.load_wellness_series("vo2max"), today),
    ]


def _load_series(today: date) -> list[dict]:
    rows = loaders.load_daily_metrics(since=today - timedelta(days=84))
    return [
        {"date": str(r["date"]), "fitness": r["ctl_atl"]["ctl"], "fatigue": r["ctl_atl"]["atl"]}
        for r in rows
        if (r.get("ctl_atl") or {}).get("ctl") is not None and r["ctl_atl"].get("atl") is not None
    ]


def _running(today: date) -> list[dict]:
    logged = _logged_run_km(loaders.load_activities())
    monday = today - timedelta(days=today.weekday())
    weeks = [monday - timedelta(weeks=12 - i) for i in range(13)]
    return [{"start": w.isoformat(), "km": logged.get(w.isoformat(), 0.0)} for w in weeks]


def _program_lifts() -> set[str]:
    return {
        exercise.get("title")
        for session in loaders.load_program().get("sessions") or []
        for exercise in session.get("exercises") or []
        if exercise.get("kind") != "mobility" and exercise.get("title") not in ("Warm Up", "Stretching")
    }


def _strength() -> list[dict]:
    program = _program_lifts()
    per_lift: dict[str, dict[date, float]] = {}
    for workout in LiftingStore().load_workouts():
        for exercise in workout.exercises:
            if exercise.title not in program:
                continue
            best = [e1rm(s.weight_kg, s.reps) for s in exercise.sets if s.type == "normal"]
            best = [b for b in best if b]
            if best:
                sessions_for = per_lift.setdefault(exercise.title, {})
                sessions_for[workout.local_date] = max(sessions_for.get(workout.local_date, 0), max(best))
    # Preferred lifts first, then the program's most logged, so a swap never empties the table.
    last = len(STRENGTH_LIFTS)
    ranked = sorted(
        per_lift,
        key=lambda n: (STRENGTH_LIFTS.index(n) if n in STRENGTH_LIFTS else last, -len(per_lift[n]), n),
    )[:6]
    out = []
    for name in ranked:
        values = [v for _, v in sorted(per_lift[name].items())]
        out.append({"name": name, "values": values, "best": round(max(values)), "latest": round(values[-1])})
    return out


def _hard_sets() -> Optional[dict]:
    workouts = LiftingStore().load_workouts()
    if not workouts:
        return None
    day = workouts[-1].local_date
    monday = day - timedelta(days=day.weekday())
    report = get_lift_volume(week_start=monday.isoformat())
    if is_lift_error(report):
        return dict(READ_ERROR)
    groups = {g.group: g for g in report.groups}
    return {
        "week_start": monday.isoformat(),
        "week_end": (monday + timedelta(days=6)).isoformat(),
        "groups": [{"group": name.capitalize(), "sets": round(groups[name].hard_sets),
                    "mev": groups[name].mev, "mav": groups[name].mav}
                   for name in SET_ORDER if name in groups],
    }


def progress_page(today: date) -> dict:
    return {
        "rings": section(lambda: _progress_rings(today)),
        "load": section(lambda: _load_series(today)),
        "running": section(lambda: _running(today)),
        "strength": section(_strength),
        "hard_sets": section(_hard_sets),
    }


CALCULATIONS = [
    ("Training base", "42-day weighted average of daily load", "Change over 7 days", "metrics/daily/DATE.yaml"),
    ("Fatigue", "7-day weighted average of daily load", "Fatigue ÷ training base", "metrics/daily/DATE.yaml"),
    ("Form", "Training base − fatigue", "Distance from +5", "metrics/daily/DATE.yaml"),
    ("Last activity", "Latest Strava or Hevy session", "Days since", "activities/"),
    ("Readiness", "Form and load trend, from the coach", "The value itself", "metrics/daily/DATE.yaml"),
    ("Load ratio", "7-day load ÷ 28-day load", "Distance from 1.05", "metrics/daily/DATE.yaml"),
    ("10K estimate", "VDOT table, from the latest race or test", None, "athlete/profile.yaml"),
    ("Needed line", "Straight line from the plan start to the goal", None, "plans/current_plan.yaml"),
    ("Estimated 1RM", "Epley: weight × (1 + reps ÷ 30), best set per session", None, "lifting/workouts/"),
    ("Hard sets", "Logged working sets by muscle, against MEV and MAV", None, "lifting/workouts/"),
    ("Sleep", "Intervals.icu wellness", "Sleep score", "wellness/"),
    ("HRV", "Intervals.icu wellness", "Against 28-day average", "wellness/"),
    ("Resting HR", "Intervals.icu wellness", "Against 28-day average", "wellness/"),
    ("VO2max", "Intervals.icu wellness, Garmin estimate", "Against 12-month best", "wellness/"),
    ("Steps", "Intervals.icu wellness, from Garmin", None, "wellness/"),
]


def _sync_results() -> dict:
    path = loaders.data_dir() / "state" / "dashboard_sync.json"
    if not path.exists():
        return {}
    try:
        return (json.loads(path.read_text(encoding="utf-8")) or {}).get("results") or {}
    except json.JSONDecodeError:
        return {}


def _status(source: str, default: str, results: dict) -> str:
    result = results.get(source) or {}
    if result and not result.get("ok", True):
        return result.get("error") or "Last sync failed"
    return default


def _wellness_note(today: date) -> str:
    sleep = loaders.load_wellness_series("sleepScore")
    hrv = loaders.load_wellness_series("hrv")
    stale = [s for s in (sleep, hrv) if s and (today - s[-1][0]).days > 3]
    if stale and len(stale) == 2 and sleep[-1][0] == hrv[-1][0]:
        return f"Sleep and HRV stopped on {scores.short_date(sleep[-1][0])}"
    if sleep and (today - sleep[-1][0]).days > 3:
        return f"Sleep stopped on {scores.short_date(sleep[-1][0])}"
    if hrv and (today - hrv[-1][0]).days > 3:
        return f"HRV stopped on {scores.short_date(hrv[-1][0])}"
    return "From Garmin and Polar Loop"


def _short_time(value: Any) -> Optional[str]:
    if not value:
        return None
    try:
        moment = value if isinstance(value, datetime) else datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    if moment.tzinfo is None:
        # Sync state files store naive UTC.
        moment = moment.replace(tzinfo=timezone.utc)
    moment = moment.astimezone()
    return f"{scores.short_date(moment.date())}, {moment:%H:%M}"


def sources_page(today: date, google_production: bool) -> dict:
    results = _sync_results()
    activities = section(loaders.load_activities)
    acts = activities if isinstance(activities, list) else []
    workouts = _safe(lambda: LiftingStore().load_workouts(), [])
    hevy = section(loaders.load_hevy_state)
    history = section(loaders.load_training_history)
    wellness_state = section(loaders.load_wellness_state)
    # Connected = a cloud copy exists (the mirror recorded a successful cloud sync); no local keys any more.
    has_key = any((e or {}).get("last_success_at") for e in (wellness_state.get("sources") or {}).values())
    latest_lift = max((w.local_date for w in workouts), default=None)
    wellness_days = _safe(lambda: sorted(
        d for field in ("restingHR", "hrv", "sleepScore", "vo2max")
        for d, _ in loaders.load_wellness_series(field)
    ), [])
    token = loaders.data_dir() / "google_calendar" / "token.json"
    token_time = datetime.fromtimestamp(token.stat().st_mtime).astimezone() if token.exists() else None
    connections = [
        {"source": "Strava", "provides": "Runs and activities", "provides_note": "",
         "status": _status("Strava", "Connected" if history.get("last_strava_sync_at") else "Not connected", results),
         "note": "", "last_sync": _short_time(history.get("last_strava_sync_at")), "last_sync_note": "",
         "latest": _safe(lambda: scores.short_date(_d(acts[-1]["date"])), None) if acts else None, "records": len(acts)},
        {"source": "Hevy", "provides": "Lifting sessions and program", "provides_note": "",
         "status": _status("Hevy", "Connected" if hevy.get("last_sync_at") else "Not connected", results),
         "note": "Read only", "last_sync": _short_time(hevy.get("last_sync_at")), "last_sync_note": "",
         "latest": scores.short_date(latest_lift) if latest_lift else None, "records": len(workouts)},
        {"source": "Intervals.icu", "provides": "Resting HR, VO2max, sleep, HRV, steps (Polar + Intervals.icu, cloud)",
         "provides_note": _safe(lambda: _wellness_note(today), ""),
         "status": _status("Intervals.icu", "Connected" if has_key else "Not connected", results),
         "note": "Cloud copy" if has_key else "Not synced yet",
         "last_sync": _short_time(
             (((wellness_state.get("sources") or {}).get("intervals") or {}).get("last_success_at"))
             or wellness_state.get("last_sync_at")),
         "last_sync_note": "",
         "latest": scores.short_date(wellness_days[-1]) if wellness_days else None,
         "records": len(set(wellness_days)) or None},
        {"source": "Google Calendar", "provides": "Receives plan sessions", "provides_note": "",
         "status": "Connected" if token_time else "Not connected",
         "note": "" if google_production else "App in Testing mode",
         "last_sync": _short_time(token_time), "last_sync_note": "Token refresh" if token_time else "",
         "latest": None, "records": None},
    ]
    if not _safe(google_calendar_enabled, False):
        connections = [c for c in connections if c["source"] != "Google Calendar"]
    return {
        "connections": connections,
        "malformed": loaders.scan_malformed(),
        "calculations": [
            {"number": n, "calculation": c, "score": s, "stored_in": p} for n, c, s, p in CALCULATIONS
        ],
    }
