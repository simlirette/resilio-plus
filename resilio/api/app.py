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
    fetch_app_lift_logs,
    fetch_moves,
    fetch_week_logs,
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
                             race_run_pace(), dry_run=True, bank_names=bank_names)
        db, athlete_id = _connect()
        return push_plan(db, plan, athlete_id, wanted, race_run_pace(), bank_names=bank_names)
    except AppLinkError as exc:
        return _err(exc)


# ------------------------------------------------------------------ logs


def sync_app_lifting() -> Union[AppLogSyncSummary, AppError]:
    """App strength and HYROX logs (done) → data/lifting/workouts, Hevy format (HYROX: its exercises only)."""
    try:
        db, athlete_id = _connect()
        logs = fetch_app_lift_logs(db, athlete_id)
    except AppLinkError as exc:
        return _err(exc)
    return sync_app_logs(logs, _store())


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
