"""HYROX API layer (spec HX2): profile, benchmarks, lookups, goal check, race results, analysis.

HYROX is an add-on: every function here is only reached through ``resilio hyrox`` or a hyrox goal.
Race results are athlete-provided only; nothing here fetches results from any website.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any, Optional, Union

from pydantic import ValidationError as PydanticValidationError

from resilio.core.hyrox import analysis, data
from resilio.core.hyrox.store import HyroxStore, HyroxStoreError
from resilio.schemas.hyrox import HyroxProfile, HyroxRaceResult, StationBenchmark


@dataclass
class HyroxError:
    """Error result from HYROX operations."""

    error_type: str  # not_found | validation | config
    message: str
    next_steps: Optional[str] = None


NO_PROFILE_STEPS = "Run: resilio hyrox profile set --level open --sex men (or women)"


def is_hyrox_error(result: object) -> bool:
    return isinstance(result, HyroxError)


# ------------------------------------------------------------ seams (tests patch)


def _store() -> HyroxStore:
    return HyroxStore()


def _athlete():
    from resilio.api.profile import ProfileError, get_profile

    p = get_profile()
    if isinstance(p, ProfileError):
        return HyroxError("not_found", p.message, "Run the first-session workflow to create a profile.")
    return p


def parse_time(text: str) -> int:
    """'1:15:00' or '75:00' or '245' -> seconds."""
    parts = [int(x) for x in text.strip().split(":")]
    if not parts or any(x < 0 for x in parts) or len(parts) > 3:
        raise ValueError(f"invalid time '{text}' (use H:MM:SS or MM:SS)")
    seconds = 0
    for x in parts:
        seconds = seconds * 60 + x
    return seconds


def format_pace(seconds_per_km: Optional[int]) -> Optional[str]:
    if seconds_per_km is None:
        return None
    return f"{seconds_per_km // 60}:{seconds_per_km % 60:02d}/km"


# ------------------------------------------------------------------ profile


def get_hyrox_profile() -> Union[HyroxProfile, HyroxError]:
    p = _athlete()
    if is_hyrox_error(p):
        return p
    if p.hyrox is None:
        return HyroxError("not_found", "No HYROX profile yet.", NO_PROFILE_STEPS)
    return p.hyrox


def _save_hyrox(hyrox: HyroxProfile) -> Union[HyroxProfile, HyroxError]:
    from resilio.api.profile import ProfileError, update_profile

    result = update_profile(hyrox=hyrox.model_dump(mode="json"))
    if isinstance(result, ProfileError):
        return HyroxError("validation", result.message)
    return result.hyrox or hyrox


def set_hyrox_profile(**changes: Any) -> Union[HyroxProfile, HyroxError]:
    p = _athlete()
    if is_hyrox_error(p):
        return p
    current = p.hyrox.model_dump(mode="json") if p.hyrox else {}
    current.update({k: v for k, v in changes.items() if v is not None})
    if not current.get("level") or not current.get("sex_category"):
        return HyroxError("validation", "A new HYROX profile needs --level and --sex.", NO_PROFILE_STEPS)
    try:
        merged = HyroxProfile.model_validate(current)
    except PydanticValidationError as exc:
        return HyroxError("validation", str(exc))
    return _save_hyrox(merged)


def add_benchmark(**fields: Any) -> Union[StationBenchmark, HyroxError]:
    prof = get_hyrox_profile()
    if is_hyrox_error(prof):
        return prof
    try:
        bench = StationBenchmark(**{k: v for k, v in fields.items() if v is not None})
    except PydanticValidationError as exc:
        return HyroxError("validation", str(exc))
    updated = prof.model_copy(update={"benchmarks": [*prof.benchmarks, bench]})
    saved = _save_hyrox(updated)
    return saved if is_hyrox_error(saved) else bench


def list_benchmarks(test: Optional[str] = None) -> Union[dict, HyroxError]:
    prof = get_hyrox_profile()
    if is_hyrox_error(prof):
        return prof
    rows = [b.model_dump(mode="json") for b in sorted(prof.benchmarks, key=lambda b: b.date)
            if test is None or b.test == test]
    return {"benchmarks": rows, "count": len(rows)}


# ------------------------------------------------------------------ lookups


def get_divisions(division: Optional[str] = None) -> Union[dict, HyroxError]:
    doc = data.load_divisions()
    if division is not None and division not in doc["divisions"]:
        return HyroxError("validation", f"Unknown division '{division}'",
                          f"Known divisions: {', '.join(doc['divisions'])}")
    divisions = doc["divisions"] if division is None else {division: doc["divisions"][division]}
    return {"season": doc["season"], "source": doc["source"], "review_by": doc["review_by"],
            "stations": doc["stations"], "divisions": divisions, "penalties": doc["penalties"],
            "erg_presets": doc["erg_presets"]}


def get_pace(division: str, finish_time: str) -> Union[dict, HyroxError]:
    try:
        seconds = parse_time(finish_time)
        pace = data.bracket_pace(division, seconds)
    except (ValueError, data.HyroxDataError) as exc:
        return HyroxError("validation", str(exc))
    bracket = data.bracket_for(seconds)
    ref = data.load_json("run_pace_by_finish.json")
    return {"division": division, "finish_s": seconds, "bracket": bracket["label"] if bracket else None,
            "avg_run_pace_s_per_km": pace, "avg_run_pace": format_pace(pace),
            "source": ref["source"], "tier": ref["tier"], "caveat": ref["caveat"]}


def _current_vdot(profile) -> tuple[Optional[float], Optional[str]]:
    from resilio.core.state import load_approval_state

    state = load_approval_state()
    approved = getattr(state, "approved_baseline_vdot", None)
    if approved:
        return float(approved), "approved_baseline"
    if getattr(profile, "vdot", None):
        return float(profile.vdot), "profile_estimate"
    return None, None


def check_goal(target_time: Optional[str] = None, division: Optional[str] = None) -> Union[dict, HyroxError]:
    """Rule H13 for the stored hyrox goal (or the given time/division)."""
    p = _athlete()
    if is_hyrox_error(p):
        return p
    goal = p.goal
    division = division or getattr(goal, "division", None) or (p.hyrox.division if p.hyrox else None)
    target_time = target_time or (goal.target_time if getattr(goal, "type", None) == "hyrox" else None)
    if not division:
        return HyroxError("validation", "No HYROX division given or stored.", NO_PROFILE_STEPS)
    if not target_time:
        return HyroxError("validation", "No HYROX target time given or stored.",
                          "Run: resilio goal set --type hyrox --date YYYY-MM-DD --time H:MM:SS")
    try:
        target_s = parse_time(target_time)
        vdot, vdot_source = _current_vdot(p)
        out = analysis.goal_check(division=division, target_s=target_s, vdot=vdot)
    except (ValueError, data.HyroxDataError) as exc:
        return HyroxError("validation", str(exc))
    out["vdot_source"] = vdot_source
    out["goal_pace"] = format_pace(out.get("goal_pace_s_per_km"))
    if out.get("band_s_per_km"):
        out["band"] = [format_pace(x) for x in out["band_s_per_km"]]
    return out


# ------------------------------------------------------------------ results


def add_result(file_path: str, replace: bool = False) -> Union[dict, HyroxError]:
    path = Path(file_path)
    if not path.exists():
        return HyroxError("not_found", f"File not found: {file_path}")
    try:
        result = HyroxRaceResult(**json.loads(path.read_text(encoding="utf-8")))
        saved, warnings = _store().add(result, replace=replace)
    except json.JSONDecodeError as exc:
        return HyroxError("validation", f"Invalid JSON: {exc}")
    except (PydanticValidationError, HyroxStoreError) as exc:
        return HyroxError("validation", str(exc))
    return {"saved": saved.name, "warnings": warnings, "result": result.model_dump(mode="json")}


def list_results() -> dict:
    rows = [{"date": r.date.isoformat(), "venue": r.venue, "division": r.division, "total_s": r.total_s}
            for r in _store().list()]
    return {"results": rows, "count": len(rows)}


def _result_on(date_str: Optional[str]) -> Union[HyroxRaceResult, HyroxError]:
    store = _store()
    if date_str is None:
        result = store.latest()
    else:
        try:
            result = store.get(date.fromisoformat(date_str))
        except ValueError:
            return HyroxError("validation", f"Invalid date '{date_str}' (use YYYY-MM-DD)")
    if result is None:
        return HyroxError("not_found", "No stored HYROX result" + (f" on {date_str}" if date_str else ""),
                          "Run: resilio hyrox result add --file result.json")
    return result


def show_result(date_str: Optional[str] = None) -> Union[dict, HyroxError]:
    result = _result_on(date_str)
    return result if is_hyrox_error(result) else result.model_dump(mode="json")


def analyze(date_str: Optional[str] = None) -> Union[dict, HyroxError]:
    result = _result_on(date_str)
    if is_hyrox_error(result):
        return result
    fresh = None
    prof = get_hyrox_profile()
    if not is_hyrox_error(prof):
        fresh_tests = sorted((b for b in prof.benchmarks if b.test == "run_1k_fresh"), key=lambda b: b.date)
        fresh = fresh_tests[-1].seconds if fresh_tests else None
    return analysis.analyze_result(result, fresh_1k_s=fresh)


# ================================================================== HX3: prescription


KNEE_TENDON_WORDS = ("knee", "tendon", "patellar", "achilles", "tendin")


def _knee_or_tendon_flag() -> bool:
    """Active knee/tendon injury memory (rule H19). Memories tagged as resolved do not count."""
    try:
        from resilio.core.memory import get_memories_by_type
        from resilio.core.repository import RepositoryIO
        from resilio.schemas.memory import MemoryType

        for m in get_memories_by_type(MemoryType.INJURY_HISTORY, RepositoryIO()):
            tags = [t.lower() for t in m.tags]
            if any("resolved" in t for t in tags):
                continue
            text = (m.content + " " + " ".join(tags)).lower()
            if any(w in text for w in KNEE_TENDON_WORDS):
                return True
    except Exception:
        return False
    return False


def _calendar_times() -> tuple[dict, dict]:
    from resilio.schemas.config import GoogleCalendarSettings

    settings = GoogleCalendarSettings()
    try:
        from resilio.core.config import get_repo_root, load_config

        cfg = load_config(get_repo_root())
        settings = getattr(getattr(cfg, "settings", None), "google_calendar", None) or settings
    except Exception:
        pass
    return dict(settings.run_day_times), dict(settings.strength_day_times)


def _plan_or_none():
    try:
        from resilio.api.plan import PlanError, get_current_plan

        plan = get_current_plan()
        return None if isinstance(plan, PlanError) else plan
    except Exception:
        return None


def _goal_target_s(goal) -> Optional[int]:
    try:
        return parse_time(goal.target_time) if goal and goal.target_time else None
    except ValueError:
        return None


def _acwr() -> Optional[float]:
    try:
        from resilio.api.metrics import get_current_metrics

        acwr = getattr(get_current_metrics(), "acwr", None)
        value = getattr(acwr, "value", acwr)
        return float(value) if isinstance(value, (int, float)) else None
    except Exception:
        return None


def is_hyrox_week(week: dict) -> bool:
    """Gate for every HYROX check: HYROX sessions in the week, or a hyrox goal."""
    if week.get("hyrox_sessions"):
        return True
    p = _athlete()
    return not is_hyrox_error(p) and getattr(getattr(p, "goal", None), "type", None) == "hyrox"


def _lifting_mrv_check():
    from resilio.core.lifting.prescription import mrv_warnings

    return lambda sets: mrv_warnings(sets, run_load=None)


def build_week_context(week: dict):
    from resilio.core.hyrox.prescription import HyroxContext, run_minutes

    p = _athlete()
    prof = None if is_hyrox_error(p) else p.hyrox
    goal = None if is_hyrox_error(p) else p.goal
    goal_is_hyrox = getattr(goal, "type", None) == "hyrox"
    run_times, strength_times = _calendar_times()
    ctx = HyroxContext(
        division=(getattr(goal, "division", None) if goal_is_hyrox else None) or (prof.division if prof else None),
        race_format=prof.format if prof else "singles",
        goal_is_hyrox=goal_is_hyrox,
        has_hyrox_profile=prof is not None,
        race_date=date.fromisoformat(goal.target_date) if goal_is_hyrox and goal.target_date else None,
        acwr=_acwr(),
        knee_or_tendon_flag=_knee_or_tendon_flag(),
        benchmarks=list(prof.benchmarks) if prof else [],
        run_time_by_day=run_times,
        strength_time_by_day=strength_times,
        mrv_check=_lifting_mrv_check(),
    )
    plan = _plan_or_none()
    n = int(week.get("week_number") or 0)
    if plan is not None and n:
        block = next((b for b in plan.hyrox_blocks if b.start_week <= n <= b.end_week), None)
        ctx.block = block
        others = [w for w in plan.weeks if w.week_number != n]
        if block is not None:
            ctx.full_sims_elsewhere_in_block = sum(
                1 for w in others if block.start_week <= w.week_number <= block.end_week
                for s in w.hyrox_sessions if s.kind == "full_sim")
        prev = next((w for w in others if w.week_number == n - 1), None)
        if prev is not None:
            ctx.prev_week_hyrox_count = len(prev.hyrox_sessions)
        before_taper = [w for w in others if w.week_number < n and w.phase != "taper" and w.workouts]
        if before_taper:
            ref = max(before_taper, key=lambda w: w.week_number)
            ctx.reference_week_minutes = (
                sum(run_minutes(x.model_dump(mode="json")) for x in ref.workouts)
                + sum(s.duration_minutes for s in ref.hyrox_sessions)) or None
    return ctx


def validate_week_hyrox(week: dict) -> dict:
    """HYROX checks for one week JSON. Never raises: a crash is an error, an unchecked week must not look checked."""
    from resilio.core.hyrox.prescription import validate_hyrox_week

    try:
        res = validate_hyrox_week(week, build_week_context(week))
    except Exception as exc:
        return {"errors": [f"The HYROX checks crashed, the week is not checked: {exc}"], "warnings": [],
                "week_planned_load": {}, "station_sets": {}}
    return res.model_dump()


def _read_week_file(file_path: str):
    path = Path(file_path)
    if not path.exists():
        return None, HyroxError("not_found", f"File not found: {file_path}")
    try:
        return json.loads(path.read_text(encoding="utf-8")), None
    except json.JSONDecodeError as exc:
        return None, HyroxError("validation", f"Invalid JSON: {exc}")


def fill_targets_file(file_path: str, overwrite: bool = False) -> Union[dict, HyroxError]:
    """Fill station loads, run paces and erg splits in a week JSON (in place)."""
    from resilio.core.hyrox.prescription import FillContext, fill_targets

    doc, err = _read_week_file(file_path)
    if err:
        return err
    p = _athlete()
    if is_hyrox_error(p):
        return p
    if p.hyrox is None:
        return HyroxError("not_found", "No HYROX profile yet.", NO_PROFILE_STEPS)
    goal = p.goal if getattr(p.goal, "type", None) == "hyrox" else None
    vdot, _src = _current_vdot(p)
    ctx = FillContext(division=(goal.division if goal and goal.division else p.hyrox.division), vdot=vdot,
                      goal_target_s=_goal_target_s(goal), benchmarks=list(p.hyrox.benchmarks))
    report = fill_targets(doc, ctx, overwrite=overwrite)
    Path(file_path).write_text(json.dumps(doc, indent=2, ensure_ascii=True), encoding="utf-8")
    return {"file": file_path, "filled": sum(1 for r in report if r["status"] == "filled"),
            "unfilled": sum(1 for r in report if r["status"] == "unfilled"), "fields": report}


def estimate_load(file_path: Optional[str] = None, kind: Optional[str] = None, minutes: Optional[int] = None,
                  rpe: Optional[int] = None) -> Union[dict, HyroxError]:
    """Planned load of a week JSON (runs + strength + HYROX), or of one hypothetical HYROX session."""
    from pydantic import ValidationError as PydValidationError

    from resilio.core.hyrox.prescription import estimate_session_load, parse_sessions, week_planned_load
    from resilio.schemas.hyrox import HyroxSession

    if file_path:
        doc, err = _read_week_file(file_path)
        if err:
            return err
        weeks = doc.get("weeks") if "weeks" in doc else [doc]
        out = []
        for w in weeks:
            sessions, errors = parse_sessions(w)
            if errors:
                return HyroxError("validation", "; ".join(errors))
            out.append({"week_number": w.get("week_number"),
                        "sessions": [{"date": s.date.isoformat(), "kind": s.kind, **estimate_session_load(s)}
                                     for s in sessions],
                        "week_planned_load": week_planned_load(w, sessions)})
        return {"weeks": out}
    if not (kind and minutes and rpe):
        return HyroxError("validation", "Give --file, or --kind with --minutes and --rpe")
    try:
        sess = HyroxSession(date=date(2000, 1, 3), day_of_week=0, week_number=1, kind=kind,
                            duration_minutes=minutes, target_rpe=rpe)
    except PydValidationError as exc:
        return HyroxError("validation", str(exc))
    return {"kind": kind, "minutes": minutes, "rpe": rpe, **estimate_session_load(sess)}


def set_hyrox_blocks(file_path: str) -> Union[dict, HyroxError]:
    """Replace MasterPlan.hyrox_blocks from a JSON list file (mirrors lift blocks set)."""
    from pydantic import TypeAdapter
    from pydantic import ValidationError as PydValidationError

    from resilio.core.hyrox.prescription import validate_hyrox_blocks
    from resilio.core.paths import current_plan_path
    from resilio.core.repository import RepositoryIO
    from resilio.schemas.hyrox import HyroxTrainingBlock

    plan = _plan_or_none()
    if plan is None:
        return HyroxError("not_found", "No training plan found.", "Create the macro plan first.")
    try:
        raw = json.loads(Path(file_path).read_text(encoding="utf-8"))
        blocks = TypeAdapter(list[HyroxTrainingBlock]).validate_python(
            raw.get("hyrox_blocks", raw) if isinstance(raw, dict) else raw)
    except FileNotFoundError:
        return HyroxError("not_found", f"File not found: {file_path}")
    except (json.JSONDecodeError, PydValidationError) as exc:
        return HyroxError("validation", f"Invalid HYROX blocks: {exc}")
    goal = plan.goal or {}
    race = goal.get("target_date") if isinstance(goal, dict) else None
    race_date = date.fromisoformat(str(race)) if race else plan.end_date
    checks = validate_hyrox_blocks(blocks, plan.total_weeks, plan.start_date, race_date, plan.phases)
    if checks["errors"]:
        return HyroxError("validation", "; ".join(checks["errors"]))
    plan.hyrox_blocks = blocks
    err = RepositoryIO().write_yaml(current_plan_path(), plan)
    if err is not None:
        return HyroxError("validation", f"Failed to save plan: {err}")
    return {"blocks": [b.model_dump(mode="json") for b in blocks], "warnings": checks["warnings"]}


def get_hyrox_blocks() -> Union[dict, HyroxError]:
    plan = _plan_or_none()
    if plan is None:
        return HyroxError("not_found", "No training plan found.", "Create the macro plan first.")
    return {"blocks": [b.model_dump(mode="json") for b in plan.hyrox_blocks]}


def _week_activities(start: date, end: date) -> list[dict]:
    from resilio.api.profile import _load_all_activities
    from resilio.core.repository import RepositoryIO

    out = []
    for a in _load_all_activities(RepositoryIO()):
        # The app says what a session was: its gym session is never a done HYROX session.
        if a.source in ("app", "hevy") and a.sport_type == "strength":
            continue
        if start <= a.date <= end:
            out.append({"id": a.id, "date": a.date, "sport_type": getattr(a.sport_type, "value", a.sport_type),
                        "name": a.name, "duration_minutes": round((a.duration_seconds or 0) / 60),
                        "rpe": getattr(a, "perceived_exertion", None)})
    return out


def _matched_sessions(week) -> list:
    """Planned HYROX sessions of a stored week that adherence matched to a synced activity."""
    from datetime import timedelta

    from resilio.core.hyrox.prescription import adherence

    acts = _week_activities(week.start_date - timedelta(days=1), week.end_date + timedelta(days=1))
    report = adherence(list(week.hyrox_sessions), acts)
    done = {(r["date"], r["kind"]) for r in report["sessions"] if r["status"] == "matched"}
    return [s for s in week.hyrox_sessions if (s.date.isoformat(), s.kind) in done]


def get_adherence(week_number: int) -> Union[dict, HyroxError]:
    """Planned HYROX sessions of plan week N vs synced activities (date ±1 day + type)."""
    from datetime import timedelta

    from resilio.core.hyrox.prescription import adherence

    plan = _plan_or_none()
    if plan is None:
        return HyroxError("not_found", "No training plan found.")
    week = next((w for w in plan.weeks if w.week_number == week_number), None)
    if week is None:
        return HyroxError("not_found", f"Week {week_number} not in current plan.")
    acts = _week_activities(week.start_date - timedelta(days=1), week.end_date + timedelta(days=1))
    return {"week_number": week_number, **adherence(list(week.hyrox_sessions), acts)}


def completed_station_sets(week_start: date, hevy_workouts: list) -> dict:
    """Station sets from completed HYROX sessions in a plan week, minus station work also logged in Hevy.

    Returns {} when the athlete has no HYROX sessions that week, so lifting output stays unchanged.
    """
    from resilio.core.hyrox.prescription import hevy_logged_stations, station_set_counts

    plan = _plan_or_none()
    if plan is None:
        return {}
    week = next((w for w in plan.weeks if w.start_date == week_start), None)
    if week is None or not week.hyrox_sessions:
        return {}
    done = _matched_sessions(week)
    skip = hevy_logged_stations(hevy_workouts)
    planned_pairs = {(s.date, getattr(seg.station, "value", seg.station)) for s in done for seg in s.segments
                     if seg.station is not None}
    sets = station_set_counts(done, skip=skip)
    return {"sets": sets, "sessions_counted": len(done),
            "deduplicated_with_hevy": sorted(f"{d.isoformat()} {st}" for d, st in planned_pairs & skip)}


def week_hyrox_sessions(week_start: date) -> list[dict]:
    """Planned HYROX sessions of the plan week starting on week_start, for the combined week view (R4).

    Empty when the week has none, so `resilio week` output is unchanged for athletes without HYROX.
    """
    from resilio.core.hyrox.prescription import estimate_session_load, session_description

    plan = _plan_or_none()
    if plan is None:
        return []
    week = next((w for w in plan.weeks if w.start_date == week_start), None)
    if week is None or not week.hyrox_sessions:
        return []
    prof = get_hyrox_profile()
    division = None if is_hyrox_error(prof) else prof.division
    out = []
    for s in sorted(week.hyrox_sessions, key=lambda x: x.date):
        load = estimate_session_load(s)
        out.append({"date": s.date.isoformat(), "day_name": s.date.strftime("%A").lower(), "kind": s.kind,
                    "title": s.title, "time_of_day": s.time_of_day, "duration_minutes": s.duration_minutes,
                    "target_rpe": s.target_rpe, "key_session": s.key_session, "status": s.status,
                    "description": session_description(s, division),
                    "planned_systemic_load_au": load["systemic_au"],
                    "planned_lower_body_load_au": load["lower_body_au"]})
    return out
