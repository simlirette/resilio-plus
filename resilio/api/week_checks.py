"""What a week JSON is compared with before it is saved: the macro plan, the profile and the runs really done."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any, Optional

from resilio.core import week_checks
from resilio.core.availability import effective_run_days_off
from resilio.core.week_checks import RunFacts


def recent_running(ref: date) -> tuple[Optional[float], Optional[float]]:
    """(longest run of the 30 days before ``ref``, average week of the 28 days before), km. (None, None) without data."""
    from resilio.api.profile import _load_all_activities
    from resilio.core.planned import RUNS
    from resilio.core.repository import RepositoryIO

    acts = _load_all_activities(RepositoryIO())
    if not acts:
        return None, None
    runs = [((ref - a.date).days, a.distance_km or 0.0) for a in acts
            if getattr(a.sport_type, "value", a.sport_type) in RUNS]
    longest = max((km for ago, km in runs if 0 < ago <= 30), default=0.0)
    return round(longest, 1), round(sum(km for ago, km in runs if 0 < ago <= 28) / 4, 1)


def saved_week(plan: Any, week: dict) -> Any:
    return next((w for w in getattr(plan, "weeks", None) or [] if w.week_number == week.get("week_number")), None)


def _missed_hyrox(before: Any, today: date) -> list[str]:
    if before is None or not before.hyrox_sessions:
        return []
    from resilio.api.hyrox import get_adherence

    report = get_adherence(before.week_number)
    rows = report["sessions"] if isinstance(report, dict) else []
    return [f"{r['date']} {r.get('title') or r['kind']}" for r in rows
            if r["status"] == "missed" and str(r["date"]) < today.isoformat()]


def _load_state() -> tuple[Optional[float], Optional[float]]:
    from resilio.api.metrics import get_current_metrics

    m = get_current_metrics()
    values = [getattr(getattr(m, name, None), "value", None) for name in ("acwr", "readiness")]
    acwr, readiness = (float(v) if isinstance(v, (int, float)) else None for v in values)
    return acwr, readiness


def week_facts(week: dict, plan: Any) -> RunFacts:
    from resilio.api.hyrox import _current_vdot
    from resilio.api.profile import ProfileError, get_profile

    today = date.today()
    start = date.fromisoformat(str(week["start_date"])[:10])
    facts = RunFacts()
    saved = saved_week(plan, week)
    if saved is not None:
        facts.plan_km = saved.target_volume_km if saved.macro_volume_km is None else saved.macro_volume_km
        facts.max_hard_runs = saved.workout_structure_hints.quality.max_sessions
        before = next((w for w in plan.weeks if w.week_number == saved.week_number - 1), None)
        if before is not None:
            facts.hard_days_before = [w.date for w in before.workouts if week_checks.is_hard_run(w.model_dump(mode="json"))]
        facts.missed_hyrox = _missed_hyrox(before, today)
    profile = get_profile()
    if not isinstance(profile, ProfileError):
        facts.vdot = _current_vdot(profile)[0]
        facts.days_off = [d.value for d in effective_run_days_off(profile.constraints)]
        race = getattr(getattr(profile, "goal", None), "target_date", None)
        facts.race_date = date.fromisoformat(str(race)[:10]) if race else None
    facts.longest_recent_km, facts.recent_week_km = recent_running(min(today, start))
    facts.acwr, facts.readiness = _load_state()
    return facts


def check_week_runs(week: dict, plan: Any) -> tuple[list[str], list[str]]:
    """(stops, warnings). A crash is a stop: an unchecked week must not look checked."""
    try:
        stops, warnings = week_checks.check_runs(week, week_facts(week, plan))
        saved = saved_week(plan, week)
        if plan is not None and saved is None:
            warnings.append(f"Week {week.get('week_number')} is not in the plan: km and hard runs were not compared")
        elif saved is not None and week.get("workout_structure_hints"):
            from resilio.schemas.plan import WorkoutStructureHints

            if WorkoutStructureHints.model_validate(week["workout_structure_hints"]) != saved.workout_structure_hints:
                warnings.append("The file changes the plan's hints for the week (workout_structure_hints): "
                                "the plan's own are kept")
        return stops, warnings
    except Exception as exc:
        return [f"The run checks crashed, the week is not checked: {exc}"], []
