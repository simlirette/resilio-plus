"""HX2 — pure HYROX analysis functions (spec HX2 'Analysis', REF §5–6)."""

from datetime import date

import pytest

from resilio.core.hyrox import analysis
from resilio.schemas.hyrox import HyroxRaceResult, StationBenchmark

STATIONS = {
    "ski_erg": 270, "sled_push": 200, "sled_pull": 260, "burpee_broad_jump": 240,
    "row_erg": 280, "farmers_carry": 110, "sandbag_lunges": 250, "wall_balls": 400,
}


def _result(runs=None, total=None, roxzone=330, division="men_open") -> HyroxRaceResult:
    runs = runs or [270, 285, 290, 288, 292, 286, 295, 310]
    total = total or sum(runs) + sum(STATIONS.values()) + roxzone
    return HyroxRaceResult(date=date(2030, 3, 2), venue="Test Venue", division=division, total_s=total,
                           runs_s=runs, stations_s=STATIONS, roxzone_s=roxzone)


def test_run_decay_pct():
    runs = [270, 285, 290, 288, 292, 286, 295, 310]
    expected = (sum(runs[1:]) / 7 - 270) / 270 * 100
    assert analysis.run_decay_pct(runs) == pytest.approx(round(expected, 1))


def test_roxzone_share_and_flag():
    r = _result(roxzone=330)
    out = analysis.roxzone_share(r)
    assert out["share"] == pytest.approx(round(330 / r.total_s, 4))
    assert out["above_elite_reference"] is (out["share"] > 0.07)
    assert out["elite_reference_share"] == 0.07


def test_compromised_penalty_with_fresh_1k():
    out = analysis.compromised_run_penalty([270, 285, 290, 288, 292, 286, 295, 310], fresh_1k_s=250)
    assert out["baseline"] == "run_1k_fresh"
    assert out["penalty_s"] == pytest.approx(round((285 + 290 + 288 + 292 + 286 + 295 + 310) / 7 - 250, 1))


def test_compromised_penalty_falls_back_to_run_1():
    out = analysis.compromised_run_penalty([270, 285, 290, 288, 292, 286, 295, 310])
    assert out["baseline"] == "run_1"
    assert out["baseline_s"] == 270


def test_station_gaps_exclude_sleds_from_totals():
    out = analysis.station_gaps(_result(), sex="men")
    rows = {row["station"]: row for row in out["stations"]}
    assert rows["sled_push"]["comparable"] is False
    assert rows["wall_balls"]["gap_s"] == 400 - 235
    comparable = [s for s in STATIONS if s not in ("sled_push", "sled_pull")]
    assert out["comparable_total_gap_s"] == sum(STATIONS[s] - rows[s]["elite_s"] for s in comparable)


def _result_with_avg_run(avg_pace: int, total_s: int) -> HyroxRaceResult:
    return _result(runs=[avg_pace] * 8, total=total_s)


@pytest.mark.parametrize(
    ("avg_pace", "expected"),
    [
        (279 - 10, "stations"),   # runs 10 s/km faster than peers finishing in the same bracket
        (279 - 9, "balanced"),
        (279 + 9, "balanced"),
        (279 + 10, "engine"),
    ],
)
def test_limiter_cutoffs(avg_pace, expected):
    out = analysis.limiter(_result_with_avg_run(avg_pace, total_s=4600))  # 1:16:40 -> bracket 4:39 (men open)
    assert out["bracket_pace_s_per_km"] == 279
    assert out["limiter"] == expected


def test_limiter_outside_table_is_unknown():
    out = analysis.limiter(_result_with_avg_run(250, total_s=3000))
    assert out["limiter"] == "unknown"


def test_goal_check_worked_example():
    """REF §5.2: T = 4:00/km -> race runs ≈ 4:33-5:00/km."""
    out = analysis.goal_check(division="men_open", target_s=4600, t_pace_s=240)
    assert out["band_s_per_km"] == [273, 300]
    assert out["goal_pace_s_per_km"] == 279
    assert out["status"] == "plausible"


def test_goal_check_needs_faster_running():
    out = analysis.goal_check(division="men_open", target_s=3700, t_pace_s=240)  # bracket 3:52 = 232
    assert out["status"] == "needs_faster_running"
    assert out["gap_s_per_km"] == 273 - 232


def test_goal_check_runs_not_limiting():
    out = analysis.goal_check(division="men_open", target_s=6000, t_pace_s=240)  # bracket 6:00 = 360
    assert out["status"] == "runs_not_limiting"
    assert out["gap_s_per_km"] == 360 - 300


def test_goal_check_no_reference_and_no_vdot():
    assert analysis.goal_check(division="men_open", target_s=3000, t_pace_s=240)["status"] == "no_reference"
    assert analysis.goal_check(division="men_open", target_s=4600)["status"] == "no_vdot"


def test_goal_check_from_vdot_uses_threshold_midpoint():
    from resilio.core.vdot.calculator import calculate_training_paces

    lo, hi = calculate_training_paces(45).threshold_pace_range
    out = analysis.goal_check(division="men_open", target_s=4600, vdot=45)
    assert out["t_pace_s_per_km"] == round((lo + hi) / 2)
    assert out["vdot"] == 45


def test_sled_trend_same_surface_only():
    bench = [
        StationBenchmark(test="sled_push_50m", date=date(2030, 1, 1), seconds=80, surface="gym turf"),
        StationBenchmark(test="sled_push_50m", date=date(2030, 2, 1), seconds=74, surface="gym turf"),
        StationBenchmark(test="sled_push_50m", date=date(2030, 2, 15), seconds=60, surface="race turf"),
        StationBenchmark(test="row_1000m", date=date(2030, 2, 1), seconds=220),
    ]
    out = analysis.sled_trend(bench, "sled_push_50m", surface="gym turf")
    assert [b["seconds"] for b in out] == [80, 74]


def test_analyze_result_bundle():
    out = analysis.analyze_result(_result())
    assert set(out) >= {"run_decay_pct", "roxzone", "compromised_run", "station_gaps", "limiter", "rule"}
