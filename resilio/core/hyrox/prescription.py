"""HX3 — HYROX prescription: load estimate, target fill, station sets, week/block validation,
calendar lines and adherence (spec 2026-11-28).

HYROX is an add-on: running and lifting keep their own validators. This module only adds HYROX
sessions, HYROX rules and the HYROX share of the combined week load. Full race equipment is assumed
(D5), so every station is prescribed as itself.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any, Callable, Iterable, Optional

from pydantic import BaseModel, Field

from resilio.core.hyrox import data
from resilio.core.load import calculate_base_effort_tss, get_multipliers, hyrox_multipliers
from resilio.schemas.hyrox import HyroxSession, HyroxTrainingBlock

# ------------------------------------------------------------------ constants (sourced)

MAX_HYROX_SESSIONS_PER_WEEK = 3  # H7 / Ketzer26
WALL_BALL_ECCENTRIC_REPS = 75  # H10
ECCENTRIC_GAP_DAYS = (1, 2)  # H10: no key run within 48 h after heavy lunges / >= 75 wall balls
SEPARATION_MIN_H, SEPARATION_TARGET_H = 3, 6  # H8
SAME_SESSION_STATION_MIN = 15  # station practice this short, right after a run, is part of the run
RIGHT_AFTER_MIN = 15  # minutes between the end of one and the start of the other
FULL_SIM_MIN_DAYS_BEFORE_RACE = 14  # H17
TAPER_DAYS = 14  # H18: last 1-2 weeks
TAPER_CUT = (0.40, 0.60)  # H18: volume -40-60 %
LONG_RUN_CAP_MIN = 90  # H6
H15_WINDOW_DAYS = 21
MAX_HARD_SESSIONS = 2  # REF §10: at most 2 Z4-5 sessions incl. bricks
RACE_DAMPER = 6  # H14 / rulebook preset
# PROVISIONAL (R): H5 says running ≈ 50 % of training time; the ±10-point tolerance is a Resilio choice.
RUN_SHARE_BAND = (0.40, 0.60)
# PROVISIONAL (R): V9 "long aerobic work" = a continuous run or erg segment of 30 min or more.
LONG_AEROBIC_SECONDS = 30 * 60
# Fallbacks reused from existing code paths (not new numbers):
FALLBACK_MIN_PER_KM = 6.5  # resilio/api/lifting.py::_week_context run-duration estimate
STRENGTH_SESSION_RPE = 6  # resilio/core/notes.py duration-fallback RPE for "strength"

KEY_RUN_TYPES = {"long_run", "tempo", "intervals", "race"}
QUALITY_RUN_TYPES = {"tempo", "intervals", "race"}
SIM_KINDS = {"brick", "half_sim", "full_sim"}
ERG_STATIONS = {"ski_erg", "row_erg"}
SLED_STATIONS = {"sled_push", "sled_pull"}

KIND_SPORT = {
    "brick": "hyrox_sim", "half_sim": "hyrox_sim", "full_sim": "hyrox_sim",
    "sled_intervals": "hyrox_sled", "technique": "hyrox_station",
}

FOCUS_PHASE = {"foundation": "base", "specific_build": "build", "race_specificity": "peak",
               "taper": "taper", "deload": "recovery"}


# ------------------------------------------------------------------ small helpers


def _v(x: Any) -> Any:
    return getattr(x, "value", x)


def _as_date(x: Any) -> Optional[date]:
    if x is None or isinstance(x, date):
        return x
    try:
        return date.fromisoformat(str(x))
    except ValueError:
        return None


def _hours(hhmm: Optional[str]) -> Optional[float]:
    if not hhmm:
        return None
    try:
        h, m = hhmm.split(":")
        return int(h) + int(m) / 60
    except ValueError:
        return None


def _pace_mid_s(pace_range: Optional[str]) -> Optional[float]:
    """'6:00-6:30' -> 375 s/km."""
    if not pace_range:
        return None
    found = re.findall(r"(\d+):(\d{2})", pace_range)
    if not found:
        return None
    secs = [int(m) * 60 + int(s) for m, s in found]
    return sum(secs) / len(secs)


def run_minutes(workout: dict) -> float:
    """Planned duration of a run workout dict (duration, else distance × pace, else distance × 6.5)."""
    if workout.get("workout_type") in (None, "rest"):
        return 0.0
    if workout.get("duration_minutes"):
        return float(workout["duration_minutes"])
    km = float(workout.get("distance_km") or 0)
    pace = _pace_mid_s(workout.get("pace_range"))
    return km * (pace / 60 if pace else FALLBACK_MIN_PER_KM)


def segment_seconds(seg) -> Optional[float]:
    if seg.duration_seconds:
        return float(seg.duration_seconds)
    if _v(seg.segment_type) == "run" and seg.distance_m:
        pace = seg.pace_s_per_km or FALLBACK_MIN_PER_KM * 60
        return seg.distance_m / 1000 * pace
    return None


def session_run_km(session: HyroxSession) -> float:
    return round(sum((s.distance_m or 0) for s in session.segments if _v(s.segment_type) == "run")
                 * session.rounds / 1000, 2)


def session_run_minutes(session: HyroxSession) -> float:
    total = 0.0
    for s in session.segments:
        if _v(s.segment_type) == "run":
            total += (segment_seconds(s) or 0) / 60
    return total * session.rounds


def _stations(session: HyroxSession) -> list:
    return [s for s in session.segments if _v(s.segment_type) == "station"]


def parse_sessions(week: dict) -> tuple[list[HyroxSession], list[str]]:
    from pydantic import ValidationError

    out, errors = [], []
    for i, raw in enumerate(week.get("hyrox_sessions") or []):
        if isinstance(raw, dict) and week.get("week_number") is not None:
            raw = {"week_number": week["week_number"], **raw}
        try:
            out.append(HyroxSession.model_validate(raw))
        except ValidationError as exc:
            first = exc.errors()[0]
            loc = ".".join(str(x) for x in first.get("loc", ()))
            errors.append(f"hyrox_sessions[{i}] invalid at {loc}: {first.get('msg')}")
    return out, errors


# ------------------------------------------------------------------ load


def session_sport(session: HyroxSession) -> str:
    kind = _v(session.kind)
    if kind in KIND_SPORT:
        return KIND_SPORT[kind]
    stations = [_v(s.station) for s in _stations(session)]
    if kind == "erg_threshold":
        ski = sum((s.distance_m or 0) for s in _stations(session) if _v(s.station) == "ski_erg")
        row = sum((s.distance_m or 0) for s in _stations(session) if _v(s.station) == "row_erg")
        return "ski_erg" if ski > row else "row_erg"
    eccentric = sum(1 for st in stations if st in ("sandbag_lunges", "wall_balls"))
    return "hyrox_lunge_wb" if stations and eccentric * 2 >= len(stations) else "hyrox_station"


def planned_run_share(session: HyroxSession) -> float:
    """Running minutes / (running + station) minutes of the plan. Stations without a time get what is left of the
    session after warm-up, cool-down and rest."""
    run = session_run_minutes(session)
    others = [s for s in session.segments if _v(s.segment_type) != "run"]
    if not run or not others:
        return 1.0 if run else 0.0
    if all(s.duration_seconds for s in others):
        work = run + sum(s.duration_seconds for s in others) * session.rounds / 60
    else:
        aside = sum(i.duration_seconds or 0 for i in [*session.warmup, *session.cooldown])
        aside += sum(s.rest_after_seconds or 0 for s in session.segments) * session.rounds
        aside += (session.rest_between_rounds_seconds or 0) * (session.rounds - 1)
        work = session.duration_minutes - aside / 60
    return min(1.0, run / work) if work > 0 else 1.0


def estimate_session_load(session: HyroxSession) -> dict[str, Any]:
    """Session RPE × duration (TSS-equivalent) × the provisional HYROX multipliers (REF §11), weighted by the
    planned minutes of running and stations like the load of a done session (resilio.core.load)."""
    base = calculate_base_effort_tss(session.target_rpe, session.duration_minutes)
    if _v(session.kind) == "erg_threshold":
        segs = _stations(session)
        dist = {st: sum((s.distance_m or 0) for s in segs if _v(s.station) == st) for st in ERG_STATIONS}
        total = sum(dist.values())
        if total:
            sysm = sum(get_multipliers(st)[0] * d for st, d in dist.items()) / total
            low = sum(get_multipliers(st)[1] * d for st, d in dist.items()) / total
        else:
            sysm, low = get_multipliers("row_erg")
    else:
        sport = session_sport(session)
        station = get_multipliers("hyrox_station" if sport == "hyrox_sim" else sport)
        sysm, low = hyrox_multipliers(planned_run_share(session), station)
    return {"systemic_au": round(base * sysm, 1), "lower_body_au": round(base * low, 1),
            "sport_type": session_sport(session)}


def _load(rpe: int, minutes: float, sport: str) -> tuple[float, float]:
    if minutes <= 0:
        return 0.0, 0.0
    base = calculate_base_effort_tss(int(rpe), int(round(minutes)))
    sysm, low = get_multipliers(sport)
    return base * sysm, base * low


def week_planned_load(week: dict, sessions: list[HyroxSession]) -> dict[str, Any]:
    """One load total for the week: runs + strength + HYROX (R4)."""
    parts = {"runs": [0.0, 0.0], "strength": [0.0, 0.0], "hyrox": [0.0, 0.0]}
    for w in week.get("workouts") or []:
        rpe = w.get("target_rpe")
        if rpe:
            s, lb = _load(rpe, run_minutes(w), "run")
            parts["runs"][0] += s
            parts["runs"][1] += lb
    for st in week.get("strength_sessions") or []:
        s, lb = _load(STRENGTH_SESSION_RPE, float(st.get("duration_minutes") or 60), "strength")
        parts["strength"][0] += s
        parts["strength"][1] += lb
    for sess in sessions:
        est = estimate_session_load(sess)
        parts["hyrox"][0] += est["systemic_au"]
        parts["hyrox"][1] += est["lower_body_au"]
    out: dict[str, Any] = {k: {"systemic_au": round(v[0], 1), "lower_body_au": round(v[1], 1)}
                           for k, v in parts.items()}
    out["total"] = {"systemic_au": round(sum(v[0] for v in parts.values()), 1),
                    "lower_body_au": round(sum(v[1] for v in parts.values()), 1)}
    out["note"] = ("Strength sessions use RPE 6 (the existing duration fallback); HYROX multipliers are "
                   "provisional (REF §11)")
    return out


# ------------------------------------------------------------------ station sets (D2)


def _muscles() -> dict[str, dict]:
    return data.load_json("station_muscles.json")["stations"]


def station_set_counts(sessions: Iterable[HyroxSession],
                       skip: Optional[set[tuple[date, str]]] = None) -> dict[str, float]:
    """Hard sets per muscle group from HYROX station segments (1 per segment per round; 0.5 secondary).

    ``skip`` holds (date, station) pairs already counted from Hevy, so station work logged twice counts once.
    """
    skip = skip or set()
    table = _muscles()
    totals: dict[str, float] = {}
    for sess in sessions:
        for seg in _stations(sess):
            station = _v(seg.station)
            if station not in table or (sess.date, station) in skip:
                continue
            for g in table[station]["primary"]:
                totals[g] = totals.get(g, 0.0) + sess.rounds
            for g in table[station]["secondary"]:
                totals[g] = totals.get(g, 0.0) + sess.rounds * 0.5
    return {g: v for g, v in sorted(totals.items()) if v}


def hevy_station(title: str) -> Optional[str]:
    patterns = data.load_json("station_muscles.json")["hevy_title_patterns"]
    text = title.lower()
    for station, rx in patterns.items():
        if re.search(rx, text):
            return station
    return None


def hevy_logged_stations(workouts: Iterable) -> set[tuple[date, str]]:
    """(date, station) pairs for Hevy workouts that contain a HYROX station exercise with working sets."""
    out: set[tuple[date, str]] = set()
    for w in workouts:
        for ex in w.exercises:
            station = hevy_station(ex.title or "")
            if station and any(s.is_working for s in ex.sets):
                out.add((w.local_date, station))
    return out


# ------------------------------------------------------------------ target fill


@dataclass
class FillContext:
    division: str
    vdot: Optional[float] = None
    goal_target_s: Optional[int] = None
    benchmarks: list = field(default_factory=list)


def _round_half(x: float) -> float:
    return round(x * 2) / 2


def _latest_benchmark(benchmarks: list, test: str):
    rows = sorted((b for b in benchmarks if _v(b.test) == test), key=lambda b: b.date)
    return rows[-1] if rows else None


def _vdot_pace(vdot: float, source: str) -> Optional[int]:
    from resilio.core.vdot.calculator import calculate_training_paces

    paces = calculate_training_paces(int(round(vdot)))
    rng = {"vdot_easy": paces.easy_pace_range, "vdot_threshold": paces.threshold_pace_range,
           "vdot_interval": paces.interval_pace_range}[source]
    return round(sum(rng) / 2)


def fill_targets(week_doc: dict, ctx: FillContext, overwrite: bool = False) -> list[dict]:
    """Fill load_kg, pace_s_per_km and split_s_per_500m in place. Never writes a number without a source."""
    report: list[dict] = []
    weeks = week_doc.get("weeks") if "weeks" in week_doc else [week_doc]
    for week in weeks:
        for si, sess in enumerate(week.get("hyrox_sessions") or []):
            for gi, seg in enumerate(sess.get("segments") or []):
                where = f"{sess.get('date')} hyrox_sessions[{si}].segments[{gi}]"
                kind = seg.get("segment_type")
                if kind == "station":
                    report.extend(_fill_station(seg, ctx, where, overwrite))
                elif kind == "run" and seg.get("distance_m"):
                    report.append(_fill_run(seg, ctx, where, overwrite))
    return report


def _fill_station(seg: dict, ctx: FillContext, where: str, overwrite: bool) -> list[dict]:
    station = seg["station"]
    out = []
    race = data.race_load(ctx.division, station)
    if race is not None and (seg.get("load_kg") is None or overwrite):
        pct = seg.get("load_pct_of_race") or 100
        seg["load_kg"] = _round_half(race * pct / 100)
        out.append({"where": where, "field": "load_kg", "value": seg["load_kg"], "status": "filled",
                    "source": f"divisions.json {ctx.division} {station} {race} kg × {pct} %"})
    if station in ERG_STATIONS and (seg.get("split_s_per_500m") is None or overwrite):
        test = "ski_1000m" if station == "ski_erg" else "row_1000m"
        bench = _latest_benchmark(ctx.benchmarks, test)
        if bench is None:
            out.append({"where": where, "field": "split_s_per_500m", "status": "unfilled",
                        "reason": f"no {test} benchmark: prescribe by RPE"})
        else:
            seg["split_s_per_500m"] = round(bench.seconds / 2)
            out.append({"where": where, "field": "split_s_per_500m", "value": seg["split_s_per_500m"],
                        "status": "filled", "source": f"{test} benchmark {bench.date} ({bench.seconds} s)"})
    return out


def _fill_run(seg: dict, ctx: FillContext, where: str, overwrite: bool) -> dict:
    if seg.get("pace_s_per_km") is not None and not overwrite:
        return {"where": where, "field": "pace_s_per_km", "status": "kept"}
    source = seg.get("pace_source")
    pace, src = None, None
    if source == "goal_bracket":
        if ctx.goal_target_s:
            pace = data.bracket_pace(ctx.division, ctx.goal_target_s)
            src = f"goal bracket {ctx.division} (run_pace_by_finish.json, tier D)"
    elif source in ("vdot_easy", "vdot_threshold", "vdot_interval") and ctx.vdot:
        pace = _vdot_pace(ctx.vdot, source)
        src = f"VDOT {ctx.vdot:g} {source}"
    if pace is None:
        reason = "no pace_source" if not source else f"no data for {source}"
        return {"where": where, "field": "pace_s_per_km", "status": "unfilled",
                "reason": f"{reason}: prescribe by RPE"}
    seg["pace_s_per_km"] = pace
    return {"where": where, "field": "pace_s_per_km", "value": pace, "status": "filled", "source": src}


# ------------------------------------------------------------------ week validation


class HyroxValidation(BaseModel):
    errors: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    week_planned_load: dict = Field(default_factory=dict)
    station_sets: dict[str, float] = Field(default_factory=dict)
    hyrox_run_km: float = 0.0
    run_time_share: Optional[float] = None
    hard_time_share: Optional[float] = None


@dataclass
class HyroxContext:
    division: Optional[str] = None
    race_format: str = "singles"
    goal_is_hyrox: bool = False
    has_hyrox_profile: bool = False
    race_date: Optional[date] = None
    acwr: Optional[float] = None
    block: Optional[HyroxTrainingBlock] = None
    full_sims_elsewhere_in_block: int = 0
    reference_week_minutes: Optional[float] = None
    prev_week_hyrox_count: Optional[int] = None
    knee_or_tendon_flag: bool = False
    benchmarks: list = field(default_factory=list)
    run_time_by_day: dict = field(default_factory=dict)  # "0".."6" -> "HH:MM"
    strength_time_by_day: dict = field(default_factory=dict)
    mrv_check: Optional[Callable[[dict[str, float]], list[str]]] = None


def _key_run_dates(workouts: list[dict]) -> list[date]:
    out = []
    for w in workouts:
        if w.get("key_workout") or w.get("workout_type") in KEY_RUN_TYPES:
            d = _as_date(w.get("date"))
            if d:
                out.append(d)
    return out


def _eccentric_heavy(sess: HyroxSession, division: Optional[str]) -> bool:
    wall_balls = 0
    for seg in _stations(sess):
        st = _v(seg.station)
        if st == "sandbag_lunges" and (seg.load_pct_of_race or 100) >= 100:
            return True
        if st == "wall_balls":
            wall_balls += (seg.reps or 0) * sess.rounds
    return wall_balls >= WALL_BALL_ECCENTRIC_REPS


def validate_hyrox_week(week: dict, ctx: HyroxContext) -> HyroxValidation:
    """HYROX rules for one week JSON (dict). Errors block the week; warnings are coaching flags."""
    res = HyroxValidation()
    sessions, parse_errors = parse_sessions(week)
    res.errors.extend(parse_errors)
    if parse_errors:
        return res
    workouts = [w for w in week.get("workouts") or [] if w.get("workout_type") not in (None, "rest")]
    strength = week.get("strength_sessions") or []

    if sessions and not ctx.has_hyrox_profile:
        res.errors.append("Week has HYROX sessions but the profile has no HYROX section "
                          "(run: resilio hyrox profile set --level open --sex men)")
    if sessions and ctx.division:
        try:
            data.race_load(ctx.division, "sled_push")
        except data.HyroxDataError as exc:
            res.errors.append(str(exc))
    if sessions and ctx.race_format != "singles":
        res.warnings.append(f"Format '{ctx.race_format}': Singles rules and loads applied (v1, spec D4)")

    # V2 frequency
    if len(sessions) > MAX_HYROX_SESSIONS_PER_WEEK:
        res.errors.append(f"{len(sessions)} HYROX sessions this week; at most {MAX_HYROX_SESSIONS_PER_WEEK} "
                          "(H7: higher HYROX-specific frequency is linked to injury)")

    key_dates = _key_run_dates(workouts)
    for sess in sessions:
        label = f"{sess.date} HYROX {sess.title or _v(sess.kind)}"
        stations = [_v(s.station) for s in _stations(sess)]
        # V4 eccentric work before key runs (H10)
        if _eccentric_heavy(sess, ctx.division):
            for kd in key_dates:
                if (kd - sess.date).days in ECCENTRIC_GAP_DAYS:
                    res.errors.append(f"{label}: heavy lunges or >= {WALL_BALL_ECCENTRIC_REPS} wall balls "
                                      f"{(kd - sess.date).days} day(s) before the key run on {kd} (H10: 48 h)")
        # V8 sled-only before key run (H11)
        if stations and set(stations) <= SLED_STATIONS:
            for kd in key_dates:
                if (kd - sess.date).days == 1:
                    res.warnings.append(f"{label}: sled-only session the day before the key run on {kd}; "
                                        "keep it moderate volume (H11)")
        # V5 same-day separation (H8)
        _check_separation(sess, label, workouts, strength, ctx, res)
        # V6 full simulation timing (H17)
        if _v(sess.kind) == "full_sim" and ctx.race_date:
            days = (ctx.race_date - sess.date).days
            if days < FULL_SIM_MIN_DAYS_BEFORE_RACE:
                res.errors.append(f"{label}: full simulation {days} days before the race; "
                                  f"at least {FULL_SIM_MIN_DAYS_BEFORE_RACE} (H17)")
        # V9 explosive + long aerobic (H9)
        if "burpee_broad_jump" in stations:
            long_seg = any((segment_seconds(s) or 0) >= LONG_AEROBIC_SECONDS
                           for s in sess.segments if _v(s.segment_type) == "run" or _v(s.station) in ERG_STATIONS)
            if long_seg:
                res.warnings.append(f"{label}: burpee broad jumps with a >= 30 min aerobic segment; "
                                    "keep explosive work apart from long aerobic work (H9)")
        # V15 damper (H14)
        if _v(sess.kind) in SIM_KINDS | {"erg_threshold"}:
            for s in _stations(sess):
                if _v(s.station) in ERG_STATIONS and s.damper is not None and s.damper != RACE_DAMPER:
                    res.warnings.append(f"{label}: {_v(s.station)} damper {s.damper}; race preset is "
                                        f"{RACE_DAMPER} (H14)")
        # V17 unfilled targets
        for s in sess.segments:
            st = _v(s.station)
            if _v(s.segment_type) == "station" and ctx.division and s.load_kg is None \
                    and data.race_load(ctx.division, st) is not None:
                res.warnings.append(f"{label}: {st} has no load_kg (run: resilio hyrox fill-targets)")
            if _v(s.segment_type) == "run" and s.distance_m and s.pace_s_per_km is None:
                res.warnings.append(f"{label}: run segment has no pace; prescribe by RPE or fill-targets")
        # V13 knee/tendon (H19)
        if ctx.knee_or_tendon_flag and ({"sandbag_lunges", "burpee_broad_jump"} & set(stations)):
            res.warnings.append(f"{label}: knee/tendon complaint on record; cut lunges and BBJ first (H19)")

    full_sims = sum(1 for s in sessions if _v(s.kind) == "full_sim")
    if full_sims and full_sims + ctx.full_sims_elsewhere_in_block > 1:
        res.errors.append("More than one full simulation in this HYROX block (H17)")

    # V10 hard sessions
    hard_runs = [w for w in workouts if w.get("workout_type") in QUALITY_RUN_TYPES]
    hard_hyrox = [s for s in sessions if s.target_rpe >= 7]
    if len(hard_runs) + len(hard_hyrox) > MAX_HARD_SESSIONS and (sessions or ctx.goal_is_hyrox):
        res.warnings.append(f"{len(hard_runs) + len(hard_hyrox)} hard sessions (quality runs + HYROX at RPE >= 7); "
                            f"keep at most {MAX_HARD_SESSIONS} (REF §10)")

    # V12 ACWR (H25)
    if ctx.acwr is not None and ctx.acwr > 1.3 and ctx.prev_week_hyrox_count is not None \
            and sessions and len(sessions) >= ctx.prev_week_hyrox_count:
        res.warnings.append(f"ACWR {ctx.acwr:.2f} > 1.3: cut HYROX sessions first "
                            f"({len(sessions)} planned vs {ctx.prev_week_hyrox_count} last week) (H25)")

    # V18 block guidance
    if ctx.block is not None and sessions:
        allowed = set(ctx.block.allowed_kinds)
        for s in sessions:
            if allowed and _v(s.kind) not in allowed:
                res.warnings.append(f"{s.date}: {_v(s.kind)} is outside this block's allowed kinds "
                                    f"({', '.join(sorted(allowed))})")
        if len(sessions) > ctx.block.hyrox_sessions_per_week:
            res.warnings.append(f"{len(sessions)} HYROX sessions; the block plans {ctx.block.hyrox_sessions_per_week}")

    week_start = _as_date(week.get("start_date"))
    # V14 lunge standard before race day (H15)
    if ctx.race_date and week_start and (ctx.race_date - week_start).days <= H15_WINDOW_DAYS and ctx.division:
        race_bag = data.race_load(ctx.division, "sandbag_lunges")
        ok = any(_v(b.test) == "lunges_100m" and (b.drops == 0) and (b.load_kg or 0) >= race_bag
                 for b in ctx.benchmarks)
        if not ok:
            res.warnings.append(f"Race within {H15_WINDOW_DAYS} days and no 100 m lunge test at race load "
                                f"({race_bag} kg) with zero drops on record (H15)")

    # time shares, long run, taper (D1: running side keeps its own logic; HYROX limits on top)
    run_min = sum(run_minutes(w) for w in workouts) + sum(session_run_minutes(s) for s in sessions)
    total_min = (sum(run_minutes(w) for w in workouts)
                 + sum(float(s.get("duration_minutes") or 60) for s in strength)
                 + sum(s.duration_minutes for s in sessions))
    hard_min = sum(run_minutes(w) for w in hard_runs) + sum(s.duration_minutes for s in hard_hyrox)
    if total_min > 0:
        res.run_time_share = round(run_min / total_min, 2)
        res.hard_time_share = round(hard_min / total_min, 2)
        if ctx.goal_is_hyrox and not (RUN_SHARE_BAND[0] <= res.run_time_share <= RUN_SHARE_BAND[1]):
            res.warnings.append(f"Running is {res.run_time_share:.0%} of training time (runs + strength + HYROX); "
                                f"HYROX target is about 50 % (H5; provisional band "
                                f"{RUN_SHARE_BAND[0]:.0%}-{RUN_SHARE_BAND[1]:.0%})")
    if ctx.goal_is_hyrox:
        for w in workouts:
            if w.get("workout_type") == "long_run" and run_minutes(w) > LONG_RUN_CAP_MIN:
                res.warnings.append(f"{w.get('date')} long run ~{run_minutes(w):.0f} min; cap at "
                                    f"~{LONG_RUN_CAP_MIN} min for HYROX and add volume through frequency or ergs (H6)")
        if ctx.race_date and week_start and (ctx.race_date - week_start).days <= TAPER_DAYS \
                and ctx.reference_week_minutes:
            this = sum(run_minutes(w) for w in workouts) + sum(s.duration_minutes for s in sessions)
            cut = 1 - this / ctx.reference_week_minutes
            if not (TAPER_CUT[0] <= cut <= TAPER_CUT[1]):
                res.warnings.append(f"Taper week: run + HYROX time {this:.0f} min is {cut:.0%} below the reference "
                                    f"week; target 40-60 % (H18)")

    # load (V7) and sets (V20)
    res.week_planned_load = week_planned_load(week, sessions)
    target = week.get("target_systemic_load_au")
    if sessions:
        if not target:
            res.errors.append("target_systemic_load_au is 0 for a week with HYROX sessions; include HYROX load "
                              "(run: resilio hyrox estimate-load)")
        elif target < res.week_planned_load["total"]["systemic_au"]:
            res.warnings.append(f"target_systemic_load_au {target:g} is below the planned week load "
                                f"{res.week_planned_load['total']['systemic_au']:g} (runs + strength + HYROX)")
    res.station_sets = station_set_counts(sessions)
    if ctx.mrv_check and res.station_sets and not strength:
        res.warnings.extend(ctx.mrv_check(res.station_sets))
    res.hyrox_run_km = round(sum(session_run_km(s) for s in sessions), 2)
    return res


def _one_session(sess: HyroxSession, what: str, gap_min: float, other_minutes: float) -> bool:
    """Up to 15 min of station practice right after a run, or an erg right after the gym: one session, H8 is off."""
    after_end = gap_min - other_minutes
    if not -5 <= after_end <= RIGHT_AFTER_MIN:  # planned minutes are rounded
        return False
    work = [s for s in sess.segments if _v(s.segment_type) != "rest"]
    if not work or any(_v(s.segment_type) == "run" for s in work):
        return False
    if what == "run":
        return sess.duration_minutes <= SAME_SESSION_STATION_MIN
    return all(_v(s.station) in ERG_STATIONS for s in work)


def _check_separation(sess: HyroxSession, label: str, workouts: list[dict], strength: list[dict],
                      ctx: HyroxContext, res: HyroxValidation) -> None:
    others = []
    for w in workouts:
        if _as_date(w.get("date")) == sess.date:
            others.append(("run", ctx.run_time_by_day.get(str(sess.date.weekday())), run_minutes(w)))
    for st in strength:
        if _as_date(st.get("date")) == sess.date:
            others.append(("strength", st.get("time_of_day") or ctx.strength_time_by_day.get(str(sess.date.weekday())),
                           float(st.get("duration_minutes") or 60)))
    if not others:
        return
    mine = _hours(sess.time_of_day)
    for what, when, minutes in others:
        theirs = _hours(when)
        if mine is None or theirs is None:
            res.warnings.append(f"{label}: same day as a {what} session; times missing, cannot check the "
                                f"{SEPARATION_TARGET_H} h gap (H8)")
            continue
        if _one_session(sess, what, (mine - theirs) * 60, minutes):
            continue
        gap = abs(mine - theirs)
        if gap < SEPARATION_MIN_H:
            res.errors.append(f"{label}: {gap:.1f} h from the {what} session; at least {SEPARATION_MIN_H} h, "
                              f"target {SEPARATION_TARGET_H} h (H8)")
        elif gap < SEPARATION_TARGET_H:
            res.warnings.append(f"{label}: {gap:.1f} h from the {what} session; target {SEPARATION_TARGET_H} h (H8)")


# ------------------------------------------------------------------ block validation


def validate_hyrox_blocks(blocks: list[HyroxTrainingBlock], total_weeks: int, plan_start: date,
                          race_date: Optional[date], phases: Optional[list[dict]] = None) -> dict[str, list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    ordered = sorted(blocks, key=lambda b: b.start_week)
    for b in ordered:
        if b.end_week > total_weeks:
            errors.append(f"Block {b.start_week}-{b.end_week} ends after week {total_weeks}")
    for a, b in zip(ordered, ordered[1:]):
        if b.start_week <= a.end_week:
            errors.append(f"Blocks {a.start_week}-{a.end_week} and {b.start_week}-{b.end_week} overlap")

    def week_start(n: int) -> date:
        return plan_start + timedelta(weeks=n - 1)

    if race_date:
        for b in ordered:
            if b.full_sim_week:
                end = week_start(b.full_sim_week) + timedelta(days=6)
                if (race_date - end).days < FULL_SIM_MIN_DAYS_BEFORE_RACE:
                    errors.append(f"Full simulation in week {b.full_sim_week} is less than "
                                  f"{FULL_SIM_MIN_DAYS_BEFORE_RACE} days before the race (H17)")
            if b.focus == "foundation" and (race_date - week_start(b.start_week)).days > 12 * 7 \
                    and set(b.allowed_kinds) - {"technique"}:
                warnings.append(f"Foundation block from week {b.start_week} is > 12 weeks out: HYROX work is "
                                "technique only when the base is weak (H1)")
    if ordered:
        last = ordered[-1]
        if last.focus != "taper" or last.end_week != total_weeks or not (1 <= last.end_week - last.start_week + 1 <= 2):
            errors.append("The last HYROX block must be a 1-2 week taper ending in the final plan week (H18)")
    if phases:
        by_week = {}
        for p in phases:
            for n in range(int(p["start_week"]), int(p["end_week"]) + 1):
                by_week[n + (1 if int(phases[0]["start_week"]) == 0 else 0)] = p["phase"]
        for b in ordered:
            want = FOCUS_PHASE[b.focus]
            got = {by_week.get(n) for n in range(b.start_week, b.end_week + 1)} - {None}
            if want != "recovery" and got and got != {want}:
                warnings.append(f"Block {b.start_week}-{b.end_week} ({b.focus}) sits in running phase(s) "
                                f"{', '.join(sorted(got))}; expected {want}")
    return {"errors": errors, "warnings": warnings}


# ------------------------------------------------------------------ calendar lines


def _mmss(seconds: int) -> str:
    return f"{seconds // 60}:{seconds % 60:02d}"


def format_segment(seg, division: Optional[str] = None) -> str:
    kind = _v(seg.segment_type)
    if kind == "rest":
        return f"rest {seg.duration_seconds or 0}s"
    if kind == "run":
        dist = f"{seg.distance_m / 1000:g} km" if seg.distance_m else f"{(seg.duration_seconds or 0) // 60} min run"
        return dist + (f" @ {_mmss(seg.pace_s_per_km)}/km" if seg.pace_s_per_km else "")
    st = _v(seg.station)
    name = st.replace("_", " ").capitalize()
    amount = f"{seg.reps}" if seg.reps else (f"{seg.distance_m} m" if seg.distance_m else
                                            f"{(seg.duration_seconds or 0)}s")
    line = f"{name} {amount}"
    if seg.load_kg:
        line += f" @ {seg.load_kg:g} kg" + (" each" if st == "farmers_carry" else "")
    if st == "wall_balls" and division:
        line += f" ({data.wall_ball_target_m(division):.2f} m)"
    if seg.split_s_per_500m:
        line += f" @ {_mmss(seg.split_s_per_500m)}/500 m"
    if seg.damper:
        line += f" damper {seg.damper}"
    return line


def session_description(sess: HyroxSession, division: Optional[str] = None) -> str:
    lines = [" → ".join(format_segment(s, division) for s in sess.segments)] if sess.segments else []
    if sess.rounds > 1:
        rest = f", {sess.rest_between_rounds_seconds // 60} min between rounds" if sess.rest_between_rounds_seconds else ""
        lines.append(f"×{sess.rounds}{rest}")
    lines.append(f"Target RPE {sess.target_rpe} · {sess.duration_minutes} min")
    if sess.notes:
        lines.append("")
        lines.append(sess.notes)
    return "\n".join(lines)


# ------------------------------------------------------------------ adherence


EXACT_TYPES = {
    "brick": {"hyrox_sim"}, "half_sim": {"hyrox_sim"}, "full_sim": {"hyrox_sim"},
    "sled_intervals": {"hyrox_sled"}, "station_capacity": {"hyrox_station", "hyrox_lunge_wb", "hyrox_sled"},
    "erg_threshold": {"ski_erg", "row_erg"}, "technique": {"hyrox_station", "hyrox_sled", "hyrox_lunge_wb"},
}
HYROX_FAMILY = {"hyrox_sim", "hyrox_station", "hyrox_sled", "hyrox_lunge_wb", "ski_erg", "row_erg"}
GENERIC_TYPES = {"crossfit", "strength", "other"}


def adherence(sessions: list[HyroxSession], activities: list[dict]) -> dict[str, Any]:
    """Match planned HYROX sessions to stored activities: same date first, then ±1 day; one activity per session.

    ``activities``: dicts with id, date (date), sport_type, name, duration_minutes, rpe.
    """
    used: set[str] = set()
    rows = []
    for sess in sorted(sessions, key=lambda s: s.date):
        best, best_rank = None, None
        for act in activities:
            if act["id"] in used:
                continue
            delta = abs((act["date"] - sess.date).days)
            if delta > 1:
                continue
            sport = act["sport_type"]
            if sport in EXACT_TYPES.get(_v(sess.kind), set()):
                quality = 0
            elif sport in HYROX_FAMILY:
                quality = 1
            elif sport in GENERIC_TYPES:
                quality = 2
            else:
                continue
            rank = (delta, quality)
            if best_rank is None or rank < best_rank:
                best, best_rank = act, rank
        if best is None:
            rows.append({"date": sess.date.isoformat(), "kind": _v(sess.kind), "title": sess.title,
                         "status": "missed"})
            continue
        used.add(best["id"])
        rows.append({
            "date": sess.date.isoformat(), "kind": _v(sess.kind), "title": sess.title, "status": "matched",
            "activity_id": best["id"], "activity_name": best.get("name"), "activity_date": best["date"].isoformat(),
            "match": ["exact", "family", "generic"][best_rank[1]],
            "planned_minutes": sess.duration_minutes, "actual_minutes": best.get("duration_minutes"),
            "planned_rpe": sess.target_rpe, "actual_rpe": best.get("rpe"),
        })
    unplanned = [{"id": a["id"], "date": a["date"].isoformat(), "name": a.get("name"), "sport_type": a["sport_type"]}
                 for a in activities if a["id"] not in used and a["sport_type"] in HYROX_FAMILY]
    matched = sum(1 for r in rows if r["status"] == "matched")
    return {"sessions": rows, "matched": matched, "planned": len(rows),
            "missing": [r for r in rows if r["status"] == "missing"], "unplanned_hyrox_activities": unplanned}
