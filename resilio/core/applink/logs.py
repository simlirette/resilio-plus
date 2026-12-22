"""HYROX app logs → coach.

* Strength logs (``source=app``, ``kind=strength``, ``status=done``) become workout files in
  ``data/lifting/workouts`` in the Hevy format, so lift history, progression, adherence and
  volume read them unchanged. Only sets the athlete finished (``done``) are written. The app's
  ``section`` and ``payload.duration_seconds`` are kept.
* :func:`week_signals` collects what the Sunday gate and the coach prompt need: missed and
  flagged sessions and the athlete's notes.
"""

from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any, Optional

from pydantic import BaseModel, Field

from resilio.core.applink.client import SupabaseRest, _in
from resilio.core.lifting.store import LiftingStore, is_app_workout_id
from resilio.schemas.lifting import HevyExercise, HevySet, HevyWorkout


class AppLogSyncSummary(BaseModel):
    fetched: int = 0
    added: int = 0
    updated: int = 0
    unchanged: int = 0
    removed: int = 0
    skipped_not_done: int = 0
    total_app_workouts: int = 0


def _ts(value: Any) -> Optional[datetime]:
    if not value:
        return None
    dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _int(value: Any) -> Optional[int]:
    return int(round(value)) if isinstance(value, (int, float)) else None


def log_to_workout(log: dict) -> Optional[HevyWorkout]:
    """A done app strength log as a Hevy-format workout; None when there is nothing to keep."""
    if log.get("deleted") or log.get("status") != "done" or log.get("kind") != "strength":
        return None
    payload = log.get("payload") or {}
    exercises: list[HevyExercise] = []
    for e in payload.get("exercises") or []:
        sets = [
            HevySet(
                index=i, type=s.get("type") or "normal", weight_kg=s.get("weight_kg"), reps=s.get("reps"),
                distance_meters=s.get("distance_meters"), duration_seconds=s.get("duration_seconds"),
            )
            for i, s in enumerate(x for x in (e.get("sets") or []) if x.get("done"))
        ]
        if not sets:
            continue
        exercises.append(HevyExercise(
            index=len(exercises), title=e.get("title") or "", exercise_template_id=e.get("template_id") or "",
            notes=e.get("notes"), section=e.get("section"), sets=sets,
        ))
    started = _ts(log.get("started_at")) or datetime.fromisoformat(f"{log['date']}T12:00:00+00:00")
    updated = _ts(log.get("updated_at"))
    return HevyWorkout(
        id=log["id"], title=log.get("title") or "", description=log.get("notes") or "",
        start_time=started, end_time=_ts(log.get("ended_at")), updated_at=updated,
        created_at=_ts(log.get("created_at")) or updated, exercises=exercises,
        source="app", planned_session_id=log.get("planned_session_id"),
        duration_seconds=_int(payload.get("duration_seconds")), rpe=log.get("rpe"),
        flag_for_coach=bool(log.get("flag_for_coach")),
    )


def fetch_app_strength_logs(db: SupabaseRest, athlete_id: str) -> list[dict]:
    return db.select("session_logs", {
        "select": "*", "athlete_id": f"eq.{athlete_id}", "source": "eq.app", "kind": "eq.strength", "order": "id",
    })


def sync_app_logs(logs: list[dict], store: LiftingStore) -> AppLogSyncSummary:
    """Write done app strength logs to ``store``; remove files of logs that are no longer done
    (discarded, reopened, or gone from the app). Hevy files are never touched."""
    summary = AppLogSyncSummary(fetched=len(logs))
    keep: set[str] = set()
    for log in logs:
        w = log_to_workout(log)
        if w is None:
            summary.skipped_not_done += 1
            continue
        keep.add(w.id)
        existing = store.load_workout(w.id)
        if existing is None:
            summary.added += 1
        elif existing.model_dump(mode="json") == w.model_dump(mode="json"):
            summary.unchanged += 1
            continue
        else:
            summary.updated += 1
        store.save_workout(w)
    for wid in sorted(store.workout_ids()):
        if is_app_workout_id(wid) and wid not in keep:
            store.delete_workout(wid)
            summary.removed += 1
    summary.total_app_workouts = len(keep)
    return summary


# ------------------------------------------------------------------ gate signals


class AppSessionSignal(BaseModel):
    log_id: str
    planned_session_id: Optional[str] = None
    date: date
    kind: str
    title: str
    status: str
    flag_for_coach: bool = False
    rpe: Optional[int] = None
    notes: str = ""
    # Finish sheet: "easy" | "right" | "hard", and body areas when the athlete reported pain (None = no pain).
    feel: Optional[str] = None
    pain_areas: Optional[list[str]] = None


class AppMovedSession(BaseModel):
    """A planned session the athlete moved in the app (session_overrides; the plan row is not edited).
    For load and adherence it counts on ``to_date``."""
    planned_session_id: str
    kind: str
    title: str
    from_date: date
    to_date: date
    note: str = ""
    moved_at: Optional[str] = None


class AppWeekSignals(BaseModel):
    start: date
    end: date
    moved: list[AppMovedSession] = Field(default_factory=list)
    missed: list[AppSessionSignal] = Field(default_factory=list)
    flagged: list[AppSessionSignal] = Field(default_factory=list)
    notes: list[AppSessionSignal] = Field(default_factory=list)
    done_planned_ids: list[str] = Field(default_factory=list)
    missed_planned_ids: list[str] = Field(default_factory=list)


def moved_sessions(overrides: list[dict], planned: list[dict], start: date, end: date) -> list[AppMovedSession]:
    """Moves whose planned day or new day falls in ``start``..``end``. A move back to the planned
    day, a deleted override, or one for a session no longer in the plan is not a move."""
    by_id = {p["id"]: p for p in planned}
    out: list[AppMovedSession] = []
    for o in overrides:
        p = by_id.get(o.get("planned_session_id"))
        if o.get("deleted") or not p:
            continue
        a, b = date.fromisoformat(str(p["date"])[:10]), date.fromisoformat(str(o["new_date"])[:10])
        if a == b or not (start <= a <= end or start <= b <= end):
            continue
        out.append(AppMovedSession(
            planned_session_id=p["id"], kind=p.get("kind", ""), title=p.get("title") or "", from_date=a, to_date=b,
            note=(o.get("note") or "").strip(), moved_at=o.get("moved_at"),
        ))
    return sorted(out, key=lambda m: (m.to_date, m.planned_session_id))


def fetch_moves(db: SupabaseRest, athlete_id: str) -> tuple[list[dict], list[dict]]:
    """The athlete's overrides and the plan rows they point to."""
    overrides = db.select("session_overrides", {"select": "*", "athlete_id": f"eq.{athlete_id}", "deleted": "is.false"})
    ids = sorted({o["planned_session_id"] for o in overrides})
    if not ids:
        return overrides, []
    planned = db.select("plan_sessions", {
        "select": "id,kind,title,date", "athlete_id": f"eq.{athlete_id}", "id": _in(ids),
    })
    return overrides, planned


def _finish_fields(log: dict) -> dict:
    """How it felt and where it hurt, from the app's Finish sheet (payload.feel / payload.pain)."""
    payload = log.get("payload") or {}
    feel = payload.get("feel")
    pain = payload.get("pain")
    return {
        "feel": feel if feel in ("easy", "right", "hard") else None,
        "pain_areas": [str(a) for a in pain] if isinstance(pain, list) else None,
    }


def week_signals(
    logs: list[dict], start: date, end: date, moved: Optional[list[AppMovedSession]] = None,
) -> AppWeekSignals:
    """Missed / flagged / noted app sessions dated ``start``..``end`` (any source, not deleted), and
    the sessions the athlete moved (``moved``, from :func:`moved_sessions`). A run cancelled in the
    app is a missed log with the athlete's note, flagged for the coach. Self-planned sessions (status
    ``planned``) are the athlete's intentions, not events: skipped."""
    out = AppWeekSignals(start=start, end=end, moved=moved or [])
    for log in sorted(logs, key=lambda x: (str(x.get("date")), str(x.get("id")))):
        d = date.fromisoformat(str(log["date"])[:10])
        if log.get("deleted") or log.get("status") == "planned" or not (start <= d <= end):
            continue
        sig = AppSessionSignal(
            log_id=log["id"], planned_session_id=log.get("planned_session_id"), date=d, kind=log.get("kind", ""),
            title=log.get("title") or "", status=log.get("status", ""), flag_for_coach=bool(log.get("flag_for_coach")),
            rpe=log.get("rpe"), notes=(log.get("notes") or "").strip(), **_finish_fields(log),
        )
        pid = sig.planned_session_id
        if sig.status == "missed":
            out.missed.append(sig)
            if pid:
                out.missed_planned_ids.append(pid)
        elif sig.status == "done" and pid:
            out.done_planned_ids.append(pid)
        if sig.flag_for_coach:
            out.flagged.append(sig)
        if sig.notes:
            out.notes.append(sig)
    return out


def fetch_week_logs(db: SupabaseRest, athlete_id: str, start: date, end: date) -> list[dict]:
    return db.select("session_logs", {
        "select": "*", "athlete_id": f"eq.{athlete_id}", "deleted": "is.false",
        "and": f"(date.gte.{start.isoformat()},date.lte.{end.isoformat()})", "order": "date",
    })
