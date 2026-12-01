"""Coach plan → HYROX app (plan_meta, plan_weeks, plan_sessions).

Mirrors ``apps/hyrox/scripts/seed-map.ts::planRows`` so a push and the one-off seed write the
same rows. Session ids are the coach ids (``w_…``, ``s_…``, ``h_…``); app logs reference them
(``log_<id>``) without a foreign key, so a regenerated week never loses a log.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

from pydantic import BaseModel, Field

from resilio.core.applink.client import SupabaseRest, _in


class AppPushReport(BaseModel):
    plan_id: str
    weeks: list[int] = Field(default_factory=list)
    sessions_upserted: int = 0
    sessions_removed: int = 0
    stale_plan_rows_removed: int = 0
    race_run_pace: Optional[str] = None
    dry_run: bool = False
    by_week: dict[int, dict[str, int]] = Field(default_factory=dict)


def _cap(text: Any) -> str:
    s = str(text or "").replace("_", " ")
    return s[:1].upper() + s[1:]


def run_title(r: dict) -> str:
    t = _cap(r.get("workout_type"))
    head = t if t.lower().endswith("run") else f"{t} run"
    km = r.get("distance_km")
    km_text = f"{km:g}" if isinstance(km, (int, float)) else str(km)
    return f"{head} · {km_text} km"


def plan_rows(
    plan: dict, athlete_id: str, now: str, weeks: Optional[set[int]] = None,
    race_run_pace: Optional[str] = None,
) -> dict[str, Any]:
    """Rows for plan_meta, plan_weeks (all weeks) and plan_sessions (``weeks`` or all)."""
    goal = dict(plan.get("goal") or {})
    goal["race_run_pace"] = race_run_pace
    meta = {
        "athlete_id": athlete_id, "plan_id": plan["id"], "goal": goal,
        "phases": plan.get("phases") or [], "updated_at": now,
    }
    week_rows, sessions = [], []
    for w in plan.get("weeks") or []:
        n = int(w["week_number"])
        week_rows.append({
            "athlete_id": athlete_id, "plan_id": plan["id"], "week_number": n,
            "start_date": w["start_date"], "end_date": w["end_date"], "phase": w["phase"],
            "target_volume_km": w.get("target_volume_km"), "is_recovery_week": bool(w.get("is_recovery_week")),
            "notes": w.get("notes"), "updated_at": now,
        })
        if weeks is not None and n not in weeks:
            continue
        base = {"athlete_id": athlete_id, "plan_id": plan["id"], "week_number": n, "updated_at": now}
        for r in w.get("workouts") or []:
            sessions.append({**base, "id": r["id"], "date": r["date"], "kind": "run",
                             "title": run_title(r), "time_of_day": None, "payload": r})
        for s in w.get("strength_sessions") or []:
            sessions.append({**base, "id": s["id"], "date": s["date"], "kind": "strength",
                             "title": s.get("title") or _cap(s.get("session_type")) or "Strength",
                             "time_of_day": s.get("time_of_day"), "payload": s})
        for i, h in enumerate(w.get("hyrox_sessions") or []):
            sessions.append({**base, "id": h.get("id") or f"h_{h['date']}_{i}", "date": h["date"], "kind": "hyrox",
                             "title": h.get("title") or "HYROX", "time_of_day": h.get("time_of_day"), "payload": h})
    return {"meta": meta, "weeks": week_rows, "sessions": sessions}


def push_plan(
    db: SupabaseRest, plan: dict, athlete_id: str, weeks: Optional[set[int]] = None,
    race_run_pace: Optional[str] = None, dry_run: bool = False, now: Optional[str] = None,
) -> AppPushReport:
    """Upsert plan_meta + every plan_weeks row + the sessions of ``weeks`` (None = all weeks).

    For each pushed week, app sessions the coach no longer plans are removed, so a regenerated
    week shows exactly the new sessions. Rows of an older plan_id are removed (new macro plan).
    """
    stamp = now or datetime.now(timezone.utc).isoformat()
    rows = plan_rows(plan, athlete_id, stamp, weeks, race_run_pace)
    pushed = sorted(weeks) if weeks is not None else [int(w["week_number"]) for w in plan.get("weeks") or []]
    report = AppPushReport(plan_id=plan["id"], weeks=pushed, race_run_pace=race_run_pace, dry_run=dry_run,
                           sessions_upserted=len(rows["sessions"]))
    for n in pushed:
        kinds = [s["kind"] for s in rows["sessions"] if s["week_number"] == n]
        report.by_week[n] = {k: kinds.count(k) for k in ("run", "strength", "hyrox")}
    if dry_run:
        return report

    db.upsert("plan_meta", [rows["meta"]], "athlete_id")
    db.upsert("plan_weeks", rows["weeks"], "athlete_id,plan_id,week_number")
    db.upsert("plan_sessions", rows["sessions"], "athlete_id,id")

    owner = {"athlete_id": f"eq.{athlete_id}"}
    for n in pushed:
        keep = [s["id"] for s in rows["sessions"] if s["week_number"] == n]
        params = {**owner, "plan_id": f"eq.{plan['id']}", "week_number": f"eq.{n}"}
        if keep:
            params["id"] = "not." + _in(keep)
        report.sessions_removed += db.delete("plan_sessions", params)
    report.stale_plan_rows_removed += db.delete("plan_weeks", {**owner, "plan_id": f"neq.{plan['id']}"})
    report.stale_plan_rows_removed += db.delete("plan_sessions", {**owner, "plan_id": f"neq.{plan['id']}"})
    return report
