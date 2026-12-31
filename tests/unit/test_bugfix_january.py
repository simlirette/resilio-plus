"""Bug check 2026-12-30, group 4 (January): a stored threshold heart rate, the published pace formula,
the length of the taper. Made-up athletes, no network."""

import json
from datetime import date, timedelta

import pytest
import yaml
from typer.testing import CliRunner

from resilio.core.repository import RepositoryIO
from resilio.schemas.vdot import RaceDistance

MONDAY = date(2027, 1, 11)


@pytest.fixture
def repo(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    return RepositoryIO()


def cli(*args):
    from resilio.cli import app

    out = CliRunner().invoke(app, list(args))
    return out.exit_code, json.loads(out.stdout)


def sec(text):
    parts = [int(p) for p in text.split(":")]
    return sum(p * 60 ** i for i, p in enumerate(reversed(parts)))


# ------------------------------------------------------------------ bug 12: the published pace formula

# VDOT: marathon, half, 10 km, 5 km race times and threshold / interval pace per mile, copied from an independent
# print of the Daniels-Gilbert tables (shuichi-running.com, VDOTpace_EN_miles.pdf, read 2026-12-31).
PUBLISHED = {
    30: ("4:49:49", "2:21:17", "1:03:49", "30:40", "10:18", "9:30"),
    35: ("4:16:06", "2:04:13", "56:02", "26:58", "9:07", "8:24"),
    36: ("4:10:19", "2:01:18", "54:42", "26:20", "8:54", "8:12"),
    37: ("4:04:47", "1:58:31", "53:27", "25:44", "8:43", "8:03"),
    40: ("3:49:37", "1:50:54", "50:00", "24:06", "8:12", "7:32"),
    45: ("3:28:16", "1:40:14", "45:13", "21:48", "7:27", "6:52"),
    50: ("3:10:40", "1:31:31", "41:19", "19:56", "6:50", "6:18"),
    55: ("2:55:55", "1:24:16", "38:05", "18:22", "6:20", "5:49"),
    60: ("2:43:22", "1:18:08", "35:21", "17:02", "5:54", "5:27"),
}
PER_KM = 1 / 1.609344


@pytest.mark.parametrize("vdot", PUBLISHED)
def test_race_times_give_the_published_level_and_back(vdot):
    from resilio.core.applink.fitness import race_time_s
    from resilio.core.vdot import calculate_vdot

    marathon, half, ten, five, _, _ = PUBLISHED[vdot]
    for dist, name, t in ((RaceDistance.MARATHON, "marathon", marathon), (RaceDistance.HALF_MARATHON, "half_marathon", half),
                          (RaceDistance.TEN_K, "10k", ten), (RaceDistance.FIVE_K, "5k", five)):
        assert calculate_vdot(dist, sec(t)).vdot == vdot
        assert race_time_s(vdot, name) == pytest.approx(sec(t), rel=0.002)


@pytest.mark.parametrize("vdot", PUBLISHED)
def test_paces_match_the_published_ones(vdot):
    from resilio.core.vdot import calculate_training_paces

    p = calculate_training_paces(vdot)
    marathon, *_, threshold, interval = PUBLISHED[vdot]
    for rng, want in ((p.threshold_pace_range, sec(threshold) * PER_KM), (p.interval_pace_range, sec(interval) * PER_KM),
                      (p.marathon_pace_range, sec(marathon) / 42.195)):
        assert sum(rng) / 2 == pytest.approx(want, abs=2)


def test_every_level_is_faster_than_the_one_below_and_zones_keep_their_order():
    from resilio.core.vdot import calculate_training_paces

    zones = ("repetition", "interval", "threshold", "marathon", "easy")
    before = None
    for vdot in range(30, 86):
        p = calculate_training_paces(vdot)
        mids = [sum(getattr(p, f"{z}_pace_range")) / 2 for z in zones]
        assert mids == sorted(mids) and all(lo < hi for lo, hi in (getattr(p, f"{z}_pace_range") for z in zones))
        assert before is None or all(now < b for now, b in zip(mids, before))
        before = mids


def test_easy_pace_stays_in_the_band_used_until_now():
    from resilio.core.vdot import calculate_training_paces

    assert calculate_training_paces(35).easy_pace_range == pytest.approx((408, 438), abs=2)  # 6:48-7:18 before


def test_a_15_km_race_has_a_level_too():
    from resilio.core.vdot import calculate_race_equivalents, calculate_vdot

    assert calculate_vdot(RaceDistance.FIFTEEN_K, sec("1:09:00")).vdot in (45, 46)
    assert calculate_race_equivalents(RaceDistance.TEN_K, 2700).predictions[RaceDistance.TEN_K] == "45:00"


@pytest.mark.parametrize("vdot", [35, 41, 50, 58])
def test_a_pace_gives_back_its_own_level(vdot):
    from resilio.core.vdot import calculate_training_paces
    from resilio.core.vdot.pace_analysis import find_vdot_from_pace

    p = calculate_training_paces(vdot)
    for zone in ("easy", "threshold", "interval"):
        assert find_vdot_from_pace(round(sum(getattr(p, f"{zone}_pace_range")) / 2), zone) == pytest.approx(vdot, abs=1)
        assert find_vdot_from_pace(1200, zone) is None


@pytest.mark.parametrize("kind, zone", [("easy", "easy"), ("tempo", "threshold"), ("intervals", "interval")])
def test_the_workout_builder_uses_the_same_paces(kind, zone):
    """It had a second, broken table: easy at 15:35 per km for level 45."""
    from resilio.core.plan import create_workout
    from resilio.core.vdot import calculate_training_paces
    from resilio.schemas.plan import PlanPhase

    w = create_workout(workout_type=kind, workout_date=MONDAY, week_number=1, day_of_week=0, phase=PlanPhase.BASE,
                       volume_target_km=40.0, profile={"vdot": 45.0})
    assert (sec(w.pace_range_min_km), sec(w.pace_range_max_km)) == getattr(calculate_training_paces(45), f"{zone}_pace_range")


def test_the_performance_overview_shows_race_times(repo, monkeypatch):
    import resilio.api.performance as perf
    from resilio.schemas.vdot import ConfidenceLevel, VDOTEstimate

    monkeypatch.setattr(perf, "api_vdot_estimate_current",
                        lambda **k: VDOTEstimate(estimated_vdot=45, confidence=ConfidenceLevel.MEDIUM, source="tempo"))
    out = perf.api_get_performance_baseline()
    assert sec(out.equivalent_race_times_current_vdot["10k"]) == pytest.approx(sec("45:13"), abs=5)


# ------------------------------------------------------------------ personal bests written before the new formula


def test_a_slower_race_never_replaces_a_faster_one(repo):
    """The old formula stored lower levels: a slower race can now have a higher level than the stored best."""
    cli("profile", "create", "--name", "Test")
    path = repo.resolve_path("data/athlete/profile.yaml")
    doc = yaml.safe_load(path.read_text(encoding="utf-8"))
    doc["personal_bests"] = {"half_marathon": {"time": "1:50:00", "date": "2026-05-01", "vdot": 38.0}}
    path.write_text(yaml.safe_dump(doc), encoding="utf-8")

    code, out = cli("profile", "set-pb", "--distance", "half_marathon", "--time", "1:52:00", "--date", "2026-11-01")
    assert code == 5 and "faster" in out["message"]
    code, _ = cli("profile", "set-pb", "--distance", "half_marathon", "--time", "1:50:00", "--date", "2026-05-01")
    assert code == 0  # the same race again: its level is worked out with the new formula
    best = yaml.safe_load(path.read_text(encoding="utf-8"))["personal_bests"]["half_marathon"]
    assert best["time"] == "1:50:00" and best["vdot"] == 40.0


# ------------------------------------------------------------------ bug 11: a stored threshold heart rate wins


def test_heart_rates_can_be_stored_and_read_back(repo):
    cli("profile", "create", "--name", "Test", "--max-hr", "190", "--resting-hr", "60")
    code, _ = cli("profile", "set", "--threshold-hr", "180")
    assert code == 0
    vitals = cli("profile", "get")[1]["data"]["vital_signs"]
    assert vitals == {"resting_hr": 60, "max_hr": 190, "threshold_hr": 180}
    cli("profile", "set", "--max-hr", "195")
    assert cli("profile", "get")[1]["data"]["vital_signs"] == {"resting_hr": 60, "max_hr": 195, "threshold_hr": 180}


def test_a_profile_can_start_with_a_threshold_heart_rate(repo):
    cli("profile", "create", "--name", "Test", "--threshold-hr", "172")
    assert cli("profile", "get")[1]["data"]["vital_signs"]["threshold_hr"] == 172


@pytest.mark.parametrize("args", [("--threshold-hr", "190"), ("--threshold-hr", "60"), ("--max-hr", "175")])
def test_an_impossible_threshold_is_refused_and_nothing_changes(repo, args):
    cli("profile", "create", "--name", "Test", "--max-hr", "190")
    cli("profile", "set", "--threshold-hr", "180")
    code, _ = cli("profile", "set", *args)
    assert code != 0
    assert cli("profile", "get")[1]["data"]["vital_signs"]["threshold_hr"] == 180


ZONES = {"zone_1": (0.50, 0.65), "zone_2": (0.65, 0.75), "zone_3": (0.75, 0.85), "zone_4": (0.85, 0.90), "zone_5": (0.90, 0.95)}


@pytest.mark.parametrize("zone", ZONES)
def test_without_a_threshold_the_zones_do_not_move(zone):
    from resilio.core.plan import _calculate_hr_ranges
    from resilio.schemas.plan import IntensityZone

    lo, hi = ZONES[zone]
    assert _calculate_hr_ranges(IntensityZone(zone), {"vital_signs": {"max_hr": 190}}) == {"low": int(190 * lo), "high": int(190 * hi)}
    assert _calculate_hr_ranges(IntensityZone(zone), {"vital_signs": {}}) == {}


def test_a_threshold_moves_every_zone_and_wins_over_the_max():
    from resilio.core.plan import _calculate_hr_ranges
    from resilio.schemas.plan import IntensityZone

    def zone(name, **vitals):
        r = _calculate_hr_ranges(IntensityZone(name), {"vital_signs": vitals})
        return r["low"], r["high"]

    assert zone("zone_4", max_hr=190, threshold_hr=180) == (170, 180)  # threshold work ends at the threshold
    assert zone("zone_2", max_hr=190, threshold_hr=180) == (130, 150)
    assert zone("zone_4", threshold_hr=180) == (170, 180)  # no max needed
    assert zone("zone_5", max_hr=185, threshold_hr=180) == (180, 185)  # never above the measured max
    assert zone("zone_2", max_hr=190, threshold_hr=171) == pytest.approx(zone("zone_2", max_hr=190), abs=1)  # 171 = 90 % of 190


def _saved_week_zones(repo, monkeypatch, **vitals):
    """Heart rate ranges the week-saving command fills in, by workout type."""
    from types import SimpleNamespace

    import resilio.api.plan as plan_api
    from resilio.schemas.profile import VitalSigns

    monkeypatch.setattr(plan_api, "get_profile", lambda: SimpleNamespace(vital_signs=VitalSigns(**vitals) if vitals else None))
    return {t: plan_api._workout_hr_range(t) for t in ("easy", "tempo", "intervals", "race")}


def test_a_saved_week_uses_the_threshold(repo, monkeypatch):
    assert _saved_week_zones(repo, monkeypatch, max_hr=190) == {
        "easy": (123, 142), "tempo": (161, 171), "intervals": (171, 180), "race": (171, 186)}  # as before
    assert _saved_week_zones(repo, monkeypatch, max_hr=195, threshold_hr=180)["tempo"] == (170, 180)
    assert _saved_week_zones(repo, monkeypatch)["easy"] == (int(189 * 0.65), int(189 * 0.75))  # no heart rate stored: no crash
    assert _saved_week_zones(repo, monkeypatch, resting_hr=60)["easy"] == (int(189 * 0.65), int(189 * 0.75))


def test_effort_from_heart_rate_uses_the_threshold():
    from resilio.core.notes import estimate_rpe_from_hr

    def rpe(hr, threshold=None, max_hr=190):
        return estimate_rpe_from_hr(average_hr=hr, max_hr_activity=None, athlete_max_hr=max_hr, duration_minutes=45,
                                    athlete_threshold_hr=threshold).value

    assert rpe(178) == 7 and rpe(150) == 5  # percentage of max, as before
    assert rpe(178, threshold=182) == 6  # just under the threshold
    assert rpe(150, threshold=182) == 4  # easy
    assert rpe(150, threshold=182, max_hr=None) == 4
    assert rpe(171, threshold=171) == rpe(171)  # 171 = 90 % of 190: same scale


def test_the_stored_threshold_reaches_the_effort_estimate():
    from resilio.core.notes import estimate_rpe
    from resilio.schemas.profile import VitalSigns
    from types import SimpleNamespace
    from tests.unit.test_vdot_pace_analysis import create_run

    run = create_run(activity_date=MONDAY, average_hr=150).model_copy(update={"has_hr_data": True})
    who = lambda **v: SimpleNamespace(vital_signs=VitalSigns(**v), vdot=None)  # noqa: E731
    hr = lambda p: next(e.value for e in estimate_rpe(run, p) if e.source == "hr_based")  # noqa: E731
    assert (hr(who(max_hr=190)), hr(who(max_hr=190, threshold_hr=182))) == (5, 4)


def test_easy_runs_are_found_with_the_threshold():
    from resilio.core.vdot.pace_analysis import analyze_recent_paces, calculate_easy_hr_range
    from tests.unit.test_vdot_pace_analysis import create_run

    assert calculate_easy_hr_range(190) == (123, 148)
    assert calculate_easy_hr_range(190, 180) == (130, 156)
    run = create_run(activity_date=date.today() - timedelta(days=2), average_hr=154)
    assert not analyze_recent_paces([run], 28, max_hr=190).easy_runs
    assert len(analyze_recent_paces([run], 28, max_hr=190, threshold_hr=180).easy_runs) == 1
    assert len(analyze_recent_paces([run], 28, threshold_hr=180).easy_runs) == 1


# ------------------------------------------------------------------ bug 13: the taper

LONGEST_TAPER = {"hyrox": 2, "5k": 2, "10k": 3, "half_marathon": 3, "marathon": 3}


def weeks(goal, total):
    from resilio.core.plan import calculate_periodization
    from resilio.schemas.plan import GoalType

    return calculate_periodization(GoalType(goal), total, MONDAY)


def test_a_38_week_hyrox_plan_has_a_2_week_taper():
    assert [(p["phase"], p["weeks"]) for p in weeks("hyrox", 38)] == [("base", 21), ("build", 9), ("peak", 6), ("taper", 2)]
    assert [(p["phase"], p["weeks"]) for p in weeks("hyrox", 16)] == [("base", 4), ("build", 6), ("peak", 4), ("taper", 2)]


@pytest.mark.parametrize("goal", LONGEST_TAPER)
def test_the_taper_has_a_limit_and_no_week_is_lost(goal):
    from resilio.core.plan import _get_minimum_weeks
    from resilio.schemas.plan import GoalType

    for total in range(_get_minimum_weeks(GoalType(goal)), 53):
        phases = weeks(goal, total)
        assert phases[-1]["phase"] == "taper" and 1 <= phases[-1]["weeks"] <= LONGEST_TAPER[goal], total
        assert sum(p["weeks"] for p in phases) == total and phases[-1]["end_week"] == total - 1
        assert phases[-1]["end_date"] == MONDAY + timedelta(weeks=total, days=-1)
        for a, b in zip(phases, phases[1:]):
            assert b["start_week"] == a["end_week"] + 1 and b["start_date"] == a["end_date"] + timedelta(days=1)


def test_the_hyrox_block_check_accepts_the_tool_s_own_taper():
    from resilio.core.validation.validation import PHASE_STANDARDS

    for goal, longest in LONGEST_TAPER.items():
        assert PHASE_STANDARDS[goal]["taper"][1] == longest
