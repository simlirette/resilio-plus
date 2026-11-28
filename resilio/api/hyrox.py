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
