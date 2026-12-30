"""
HYROX app API (coach side): push the plan to the app, pull app logs.

Every function returns a model or an ``AppError``; nothing raises for expected failures.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Optional, Union

from resilio.core.applink.client import AppLinkError, SupabaseRest, connect
from resilio.core.applink.logs import (
    AppLogSyncSummary,
    AppWeekSignals,
    fetch_app_session_logs,
    fetch_moves,
    fetch_week_logs,
    fetch_zones,
    moved_sessions,
    sync_app_logs,
    week_signals,
)
from resilio.core.applink.push import AppPushReport, push_plan
from resilio.core.lifting.store import LiftingStore


@dataclass
class AppError:
    error_type: str  # config | auth | not_found | network | api_error | validation
    message: str
    next_steps: Optional[str] = None


def is_app_error(result: object) -> bool:
    return isinstance(result, AppError)


_STEPS = {
    "config": "Add the hyrox_app block (supabase_url, service_role_key, athlete_email) to config/secrets.local.yaml.",
    "auth": "Copy the service-role key again: supabase projects api-keys --reveal.",
    "not_found": "Run the app seed once: pnpm --filter @resilio/hyrox seed.",
    "network": "Check the connection and retry.",
}


def _err(exc: AppLinkError) -> AppError:
    return AppError(exc.kind, exc.message, _STEPS.get(exc.kind))


# ------------------------------------------------------------ seams (tests patch)


def _connect() -> tuple[SupabaseRest, str]:
    return connect()


def _store() -> LiftingStore:
    return LiftingStore()


def _load_profile():
    """The coach profile (profile.yaml), or None when it can't be read."""
    from resilio.api.profile import ProfileError, get_profile

    p = get_profile()
    return None if isinstance(p, ProfileError) else p


def _save_profile(profile) -> None:
    from resilio.core.paths import athlete_profile_path
    from resilio.core.repository import RepositoryIO

    err = RepositoryIO().write_yaml(athlete_profile_path(), profile)
    if err is not None:
        raise AppLinkError("io", f"Could not save the profile: {err}")


def _lifting_days() -> set[str]:
    p = _load_profile()
    if p is None or p.lifting is None:
        return set()
    return {str(d).lower() for d in [*p.lifting.gym_days, *p.lifting.optional_days]}


def _headline() -> Optional[str]:
    p = _load_profile()
    return getattr(p.goal, "headline", None) if p is not None and p.goal is not None else None


def _plan_dict() -> Union[dict, AppError]:
    from resilio.api.plan import PlanError, get_current_plan

    plan = get_current_plan()
    if isinstance(plan, PlanError):
        return AppError("not_found", plan.message, "Create a plan first (macro-plan-create).")
    return plan.model_dump(mode="json")


def race_run_pace() -> Optional[str]:
    """Goal race run pace ("m:ss") for a Singles HYROX goal; None when not known.

    The pace table (run_pace_by_finish.json) covers Singles only, so a Doubles goal gets None
    rather than a Singles number.
    """
    try:
        from resilio.api.hyrox import check_goal, get_hyrox_profile, is_hyrox_error

        prof = get_hyrox_profile()
        if is_hyrox_error(prof) or str(getattr(prof, "format", "singles")) != "singles":
            return None
        out = check_goal()
        if is_hyrox_error(out) or not isinstance(out, dict):
            return None
        sec = out.get("goal_pace_s_per_km")
        return f"{sec // 60}:{sec % 60:02d}" if isinstance(sec, int) else None
    except Exception:  # pace is a nice-to-have; a push never fails on it
        return None


# ------------------------------------------------------------------ push


def overlay_weekly_json(plan: dict, file_path: str) -> Union[list[int], AppError]:
    """Replace plan weeks with the weeks of a weekly-plan JSON (in memory only; the plan file is
    untouched). For previews of a generated week that is not applied, e.g. a dry run."""
    import json
    from pathlib import Path

    from resilio.schemas.plan import WeekPlan

    path = Path(file_path)
    if not path.exists():
        return AppError("not_found", f"File not found: {file_path}")
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
        by_no = {int(w["week_number"]): i for i, w in enumerate(plan.get("weeks") or [])}
        done = []
        for raw in doc.get("weeks") or [doc]:
            n = int(raw["week_number"])
            if n not in by_no:
                return AppError("not_found", f"Week {n} of {file_path} is not in the current plan.")
            week = dict(raw)
            week.setdefault("workout_structure_hints", plan["weeks"][by_no[n]].get("workout_structure_hints"))
            for item in [*(week.get("workouts") or []), *(week.get("strength_sessions") or []),
                         *(week.get("hyrox_sessions") or [])]:
                item.setdefault("week_number", n)
            plan["weeks"][by_no[n]] = WeekPlan.model_validate(week).model_dump(mode="json")
            done.append(n)
        return done
    except Exception as exc:  # invalid JSON or week: report, never raise
        return AppError("validation", f"{path.name}: {str(exc)[:600]}")


def push_to_app(
    weeks: Optional[list[int]] = None, all_weeks: bool = False, dry_run: bool = False,
    from_json: Optional[str] = None,
) -> Union[AppPushReport, AppError]:
    """Upsert plan_meta + plan_weeks and the sessions of ``weeks`` (or every week).

    ``from_json``: push the weeks of a weekly-plan JSON instead of the stored ones (defaults
    ``weeks`` to the file's weeks).
    """
    plan = _plan_dict()
    if isinstance(plan, AppError):
        return plan
    if from_json:
        overlaid = overlay_weekly_json(plan, from_json)
        if isinstance(overlaid, AppError):
            return overlaid
        if not weeks and not all_weeks:
            weeks = overlaid
    known = {int(w["week_number"]) for w in plan.get("weeks") or []}
    wanted: Optional[set[int]] = None if all_weeks else set(weeks or [])
    if wanted is not None:
        if not wanted:
            return AppError("validation", "Give --week N (repeatable) or --all.")
        unknown = sorted(wanted - known)
        if unknown:
            return AppError("not_found", f"Week(s) {unknown} not in the current plan (weeks 1-{max(known, default=0)}).")
    bank_names = {r.id: r.name for r in _store().load_bank()}
    try:
        if dry_run:
            return push_plan(SupabaseRest("http://dry-run", "-"), plan, "dry-run", wanted,
                             race_run_pace(), dry_run=True, bank_names=bank_names, headline=_headline())
        db, athlete_id = _connect()
        return push_plan(db, plan, athlete_id, wanted, race_run_pace(), bank_names=bank_names, headline=_headline())
    except AppLinkError as exc:
        return _err(exc)


# ------------------------------------------------------------------ profile


def pull_app_profile() -> Union[dict, AppError]:
    """App Profile → profile.yaml (``resilio app profile pull``). No app row: create it from the coach profile.

    Returns ``{created, changes, notes, warnings, profile}``; the profile is saved only after a successful read.
    """
    from datetime import datetime, timezone

    from resilio.core.applink.profile import pull_profile
    from resilio.core.availability import days_problem, effective_run_days_off

    profile = _load_profile()
    if profile is None:
        return AppError("not_found", "No coach profile to pull into.", "Create it first: resilio profile create.")
    try:
        db, athlete_id = _connect()
        res = pull_profile(db, athlete_id, profile, _lifting_days(), datetime.now(timezone.utc).isoformat())
        if res.changes:
            _save_profile(res.profile)
    except AppLinkError as exc:
        return _err(exc)
    problem = days_problem(res.profile)
    p = res.profile
    return {
        "created": res.created,
        "changes": res.changes,
        "notes": res.notes,
        "warnings": [problem] if problem else [],
        "profile": {
            "age": p.age,
            "birth_date": p.birth_date,
            "max_time_per_session_minutes": p.constraints.max_time_per_session_minutes if p.constraints else None,
            "app_rest_days": [d.value for d in (p.constraints.app_rest_days if p.constraints else [])],
            "effective_run_days_off": [d.value for d in effective_run_days_off(p.constraints)],
            "training_place": p.training_place,
            "current_injury": p.current_injury,
            "body_weight_kg": p.body_weight_kg,
            "body_weight_day": p.body_weight_day,
        },
    }


def push_app_profile_fields(birth_date: Optional[str], max_session_minutes: Optional[int]) -> Optional[dict]:
    """``resilio profile set --birth-date / --max-session-minutes`` → the app row too. None when neither is given."""
    from datetime import datetime, timezone

    from resilio.core.applink.profile import push_profile_fields

    fields: dict = {}
    if birth_date is not None:
        fields["birth_date"] = birth_date
    if max_session_minutes is not None:
        fields["max_session_min"] = max_session_minutes
    if not fields:
        return None
    try:
        db, athlete_id = _connect()
        push_profile_fields(db, athlete_id, fields, datetime.now(timezone.utc).isoformat())
    except Exception:  # noqa: BLE001 - any failure: the coach value stands until the next pull
        return {"ok": False, "message": "The app could not be reached: this change will be replaced by the app's value at the next pull."}
    return {"ok": True, "message": "The app profile was updated too."}


# ------------------------------------------------------------------ fitness


def _vdot_estimate():
    """The coach's current running estimate (VDOTEstimate or VDOTError)."""
    from resilio.api.vdot import estimate_current_vdot

    return estimate_current_vdot()


def _hr_sessions() -> list[tuple[date, Optional[float]]]:
    """(day, session max heart rate) of every synced activity, any sport."""
    from resilio.core.paths import get_activities_dir
    from resilio.core.repository import ReadOptions, RepositoryIO
    from resilio.schemas.activity import NormalizedActivity

    repo, out = RepositoryIO(), []
    for f in Path(get_activities_dir()).rglob("*.yaml"):
        a = repo.read_yaml(str(f), NormalizedActivity, ReadOptions())
        if isinstance(a, NormalizedActivity):
            out.append((a.date, a.max_hr))
    return out


def app_fitness(today: Optional[date] = None) -> Union[dict, AppError]:
    """Today's fitness_inputs row (``resilio app fitness``): running estimate, race time, max heart rate.

    No running estimate → nothing written, the reason returned. Returns ``{row, message}``."""
    from datetime import datetime, timezone

    from resilio.api.vdot import VDOTError
    from resilio.core.applink.fitness import fitness_row, push_fitness, race_distance, second_max_hr

    today = today or date.today()
    est = _vdot_estimate()
    if isinstance(est, VDOTError):
        return AppError("insufficient_data", f"No running estimate, nothing sent: {est.message}",
                        "Sync runs (resilio sync) and try again.")
    profile = _load_profile()
    goal = profile.goal.type if profile is not None and profile.goal is not None else None
    distance = race_distance(goal)
    hr = second_max_hr(_hr_sessions(), today)
    try:
        db, athlete_id = _connect()
        row = fitness_row(athlete_id, today, est.estimated_vdot, est.confidence, distance, hr,
                          datetime.now(timezone.utc).isoformat())
        push_fitness(db, row)
    except AppLinkError as exc:
        return _err(exc)
    km = {"5k": "5 km", "10k": "10 km", "half_marathon": "half marathon", "marathon": "marathon"}[distance]
    t = row["race_time_s"]
    clock = f"{t // 3600}:{t % 3600 // 60:02d}:{t % 60:02d}" if t >= 3600 else f"{t // 60}:{t % 60:02d}"
    hr_text = f"max heart rate {hr[0]} ({hr[1].isoformat()})" if hr else "no max heart rate (fewer than 3 sessions with heart rate)"
    return {
        "row": row,
        "message": f"Fitness sent to the app: VO2max estimate {est.estimated_vdot} ({row['confidence']}), "
                   f"{km} {clock}, {hr_text}",
    }


# ------------------------------------------------------------------ logs


def sync_app_lifting() -> Union[AppLogSyncSummary, AppError]:
    """App strength and HYROX logs (done) → data/lifting/workouts, Hevy format (HYROX: its exercises only).

    Sessions Strava does not have (typed runs too) also become activities, and the metrics are updated."""
    from resilio.core.app_sessions import rebuild_app_activities, save_app_sessions
    from resilio.core.repository import RepositoryIO
    from resilio.core.workflows import WorkflowLock, WorkflowLockError, recompute_all_metrics

    try:
        db, athlete_id = _connect()
        logs = fetch_app_session_logs(db, athlete_id)
        zones = fetch_zones(db, athlete_id)
    except AppLinkError as exc:
        return _err(exc)
    summary = sync_app_logs([x for x in logs if x.get("kind") != "run"], _store())
    repo = RepositoryIO()
    try:
        with WorkflowLock(operation="lift sync", repo=repo):
            noted = save_app_sessions(repo, logs, zones)
            load = rebuild_app_activities(repo)
            changed = [d for d in (noted, load.earliest_changed) if d is not None and d <= date.today()]
            if changed:
                recompute_all_metrics(repo, start_date=min(changed), end_date=date.today())
    except WorkflowLockError as exc:
        return AppError("lock", f"Workouts are saved, but the training load is not updated: {exc}",
                        "Another sync is running. Try again in a minute.")
    summary.load_only_in_app, summary.load_in_strava = load.stored, load.in_strava
    return summary


def get_week_signals(start: date, end: date) -> Union[AppWeekSignals, AppError]:
    """Missed / flagged / noted app sessions between ``start`` and ``end`` (inclusive), and moved ones."""
    try:
        db, athlete_id = _connect()
        overrides, planned = fetch_moves(db, athlete_id)
        moved = moved_sessions(overrides, planned, start, end)
        return week_signals(fetch_week_logs(db, athlete_id, start, end), start, end, moved)
    except AppLinkError as exc:
        return _err(exc)


# --------------------------------------------------------------- exercise bank

DEFAULT_ENDUR = "docs/training_books/hyrox/endur-roncevic/raw"


def _endur_dir(endur: Optional[str]) -> Path:
    from resilio.core.config import get_repo_root

    p = Path(endur) if endur else get_repo_root() / DEFAULT_ENDUR
    return p if p.is_absolute() else get_repo_root() / p


def bank_draft(endur: Optional[str] = None) -> Union[dict, AppError]:
    """Write data/lifting/exercise_bank_review.yaml from the Hevy catalog + ENDUR extract.

    Never overwrites an existing review file.
    """
    from resilio.core.lifting import bank as B

    store = _store()
    path = store.base / "exercise_bank_review.yaml"
    if path.exists():
        return AppError("validation", f"{path} exists: edit it, or delete it to start over.")
    try:
        d = B.draft_review(
            list(store.load_hevy_templates().values()), B.read_endur(_endur_dir(endur))
        )
    except B.BankError as exc:
        return AppError("validation", str(exc))
    B.save_review(path, d)
    return {"path": str(path), "links": len(d.links), "families": len(d.families),
            "kinds": len(d.kinds)}


def bank_build(endur: Optional[str] = None) -> Union[dict, AppError]:
    """Build data/lifting/exercise_bank.json from the Hevy catalog, ENDUR extract and review."""
    from resilio.core.lifting import bank as B

    store = _store()
    path = store.base / "exercise_bank_review.yaml"
    if not path.exists():
        return AppError("not_found", f"{path} not found.", "Run: resilio app bank draft")
    try:
        review = B.load_review(path)
        rows = B.build_bank(
            list(store.load_hevy_templates().values()), B.read_endur(_endur_dir(endur)), review
        )
        B.check_names(rows, review.distinct)
    except B.BankError as exc:
        return AppError("validation", str(exc))
    store.save_bank(rows)
    return {"rows": len(rows), "endur_only": sum(r.id.startswith("b_") for r in rows),
            "not_counted": sum(r.kind != "strength" for r in rows)}


def bank_push() -> Union[dict, AppError]:
    """Upsert data/lifting/exercise_bank.json into the app's exercise_bank table."""
    from resilio.core.applink.push import push_bank
    from resilio.core.lifting.bank import BankError

    try:
        rows = _store().load_bank(strict=True)
    except BankError as exc:
        return AppError("validation", str(exc))
    if not rows:
        return AppError("not_found", "No exercise bank built.", "Run: resilio app bank build")
    try:
        db, _ = _connect()
        return push_bank(db, rows)
    except AppLinkError as exc:
        return _err(exc)
