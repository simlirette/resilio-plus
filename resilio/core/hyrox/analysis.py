"""Pure HYROX analysis functions (spec HX2; REF §5.2, §5.3, §6).

Inputs are athlete-provided race results and benchmarks, plus the data files in this package.
Nothing here fetches results from any website.
"""

from __future__ import annotations

from typing import Any, Iterable, Optional

from resilio.core.hyrox import data
from resilio.schemas.hyrox import HyroxRaceResult, StationBenchmark

ELITE_ROXZONE_SHARE = 0.07  # Rappelt26: Roxzone ≈ 7 % of elite race time (REF §2)
COMPROMISED_REFERENCE = "Fast Talk Labs rule of thumb: race km ≈ fresh interval km + 20-30 s (tier C)"
RUN_SPEED_SHARE_OF_T = (0.80, 0.88)  # REF §5.2: race run speed ≈ 0.80-0.88 × T-pace speed (tier R)

# PROVISIONAL (R): cut-offs for the peer-relative limiter. A percentile version waits for the
# Fernández-Navarrete 2026 station percentiles (REF §5.1).
LIMITER_CUTOFF_S_PER_KM = 10

RULE_TEXT = {
    "stations": "H2: runs are ahead of the stations — add 1 strength and 1 station session per week, keep run volume.",
    "engine": "H3: stations are ahead of the runs — raise run frequency and volume (≤ 10 %/week) and add a threshold run.",
    "balanced": "Balanced profile — keep the current split of running and station work.",
    "unknown": "No peer reference for this finish time — judge from tests and archetype.",
}


def _mean(xs: Iterable[float]) -> float:
    xs = list(xs)
    return sum(xs) / len(xs)


def run_decay_pct(runs_s: list[int]) -> float:
    """(mean of Runs 2–8 − Run 1) / Run 1 × 100 (REF §6)."""
    return round((_mean(runs_s[1:]) - runs_s[0]) / runs_s[0] * 100, 1)


def roxzone_share(result: HyroxRaceResult) -> dict[str, Any]:
    share = round(result.roxzone_s / result.total_s, 4)
    return {"share": share, "elite_reference_share": ELITE_ROXZONE_SHARE,
            "above_elite_reference": share > ELITE_ROXZONE_SHARE}


def compromised_run_penalty(runs_s: list[int], fresh_1k_s: Optional[int] = None) -> dict[str, Any]:
    """Mean compromised 1 km (Runs 2–8) minus a fresh 1 km; Run 1 stands in when no fresh test exists."""
    baseline, baseline_s = ("run_1k_fresh", fresh_1k_s) if fresh_1k_s else ("run_1", runs_s[0])
    return {"penalty_s": round(_mean(runs_s[1:]) - baseline_s, 1), "baseline": baseline,
            "baseline_s": baseline_s, "reference": COMPROMISED_REFERENCE}


def _sex(division: str) -> str:
    return division.split("_", 1)[0]


def station_gaps(result: HyroxRaceResult, sex: Optional[str] = None) -> dict[str, Any]:
    """Station time minus the Top-100 Season 7 reference. Sleds are listed but never totalled (H20)."""
    sex = sex or _sex(result.division)
    rows, total = [], 0
    for station in [s["key"] for s in data.stations()]:
        athlete_s = result.stations_s[station]
        elite_s = data.elite_time(sex, station)
        comparable = data.elite_comparable(station)
        gap = None if elite_s is None else athlete_s - elite_s
        rows.append({"station": station, "athlete_s": athlete_s, "elite_s": elite_s, "gap_s": gap,
                     "comparable": comparable})
        if comparable and gap is not None:
            total += gap
    return {"stations": rows, "comparable_total_gap_s": total,
            "note": "Sled times depend on venue and turf; they are shown but not compared (H20)."}


def limiter(result: HyroxRaceResult) -> dict[str, Any]:
    """Average run pace vs the average of peers who finished in the same 5-minute bracket (tier R)."""
    avg_pace = round(_mean(result.runs_s))  # each run is 1 km, so s per run = s/km
    peer = data.bracket_pace(result.division, result.total_s)
    if peer is None:
        verdict, gap = "unknown", None
    else:
        gap = avg_pace - peer
        if gap <= -LIMITER_CUTOFF_S_PER_KM:
            verdict = "stations"
        elif gap >= LIMITER_CUTOFF_S_PER_KM:
            verdict = "engine"
        else:
            verdict = "balanced"
    return {"avg_run_pace_s_per_km": avg_pace, "bracket_pace_s_per_km": peer, "peer_run_gap_s_per_km": gap,
            "limiter": verdict, "cutoff_s_per_km": LIMITER_CUTOFF_S_PER_KM, "provisional": True}


def goal_check(division: str, target_s: int, vdot: Optional[float] = None,
               t_pace_s: Optional[int] = None) -> dict[str, Any]:
    """Rule H13: is the goal's bracket run pace inside the band the athlete's threshold pace supports?"""
    goal_pace = data.bracket_pace(division, target_s)
    out: dict[str, Any] = {"division": division, "target_s": target_s, "goal_pace_s_per_km": goal_pace,
                           "vdot": vdot, "rule": "H13",
                           "sources": "goal pace: run_pace_by_finish.json (tier D); band: REF §5.2 (tier R)"}
    if goal_pace is None:
        return {**out, "status": "no_reference"}
    if t_pace_s is None:
        if vdot is None:
            return {**out, "status": "no_vdot"}
        from resilio.core.vdot.calculator import calculate_training_paces

        lo, hi = calculate_training_paces(int(round(vdot))).threshold_pace_range
        t_pace_s = round((lo + hi) / 2)
    fast = round(t_pace_s / RUN_SPEED_SHARE_OF_T[1])
    slow = round(t_pace_s / RUN_SPEED_SHARE_OF_T[0])
    if goal_pace < fast:
        status, gap = "needs_faster_running", fast - goal_pace
    elif goal_pace > slow:
        status, gap = "runs_not_limiting", goal_pace - slow
    else:
        status, gap = "plausible", 0
    return {**out, "t_pace_s_per_km": t_pace_s, "band_s_per_km": [fast, slow], "status": status,
            "gap_s_per_km": gap}


def sled_trend(benchmarks: Iterable[StationBenchmark], test: str, surface: str) -> list[dict[str, Any]]:
    """Sled benchmarks of one test on one surface, oldest first (H20)."""
    rows = [b for b in benchmarks if b.test == test and (b.surface or "").strip().lower() == surface.strip().lower()]
    return [{"date": b.date.isoformat(), "seconds": b.seconds, "load_kg": b.load_kg}
            for b in sorted(rows, key=lambda b: b.date)]


def analyze_result(result: HyroxRaceResult, fresh_1k_s: Optional[int] = None) -> dict[str, Any]:
    lim = limiter(result)
    return {
        "date": result.date.isoformat(), "venue": result.venue, "division": result.division,
        "total_s": result.total_s,
        "run_decay_pct": run_decay_pct(result.runs_s),
        "roxzone": roxzone_share(result),
        "compromised_run": compromised_run_penalty(result.runs_s, fresh_1k_s),
        "station_gaps": station_gaps(result),
        "limiter": lim,
        "rule": RULE_TEXT[lim["limiter"]],
    }
