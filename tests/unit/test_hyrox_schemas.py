"""HX2 — HYROX profile schemas (spec 2026-11-28; D5: no equipment fields)."""

from datetime import date
from pathlib import Path

import pytest
import yaml
from pydantic import ValidationError

from resilio.schemas.hyrox import (
    BenchmarkTest,
    HyroxFormat,
    HyroxProfile,
    HyroxStation,
    StationBenchmark,
)
from resilio.schemas.profile import AthleteProfile

REGRESSION_PROFILE = Path(__file__).parent.parent / "fixtures" / "regression" / "profile.yaml"


def _profile(**kw) -> HyroxProfile:
    base = {"level": "open", "sex_category": "men"}
    base.update(kw)
    return HyroxProfile(**base)


def test_division_property():
    assert _profile().division == "men_open"
    assert _profile(level="pro", sex_category="women").division == "women_pro"


def test_defaults():
    p = _profile()
    assert p.format == HyroxFormat.SINGLES.value
    assert p.benchmarks == []
    assert p.double_days_possible is False


def test_no_equipment_fields():
    """D5 superseded: full HYROX equipment is assumed; the profile models none of it."""
    fields = set(HyroxProfile.model_fields)
    assert not fields & {"equipment", "approved_substitutes"}
    with pytest.raises(ValidationError):
        _profile(equipment={"sled_and_turf": True})


def test_round_trip_yaml():
    p = _profile(archetype="runner", benchmarks=[
        {"test": "ski_1000m", "date": "2030-01-08", "seconds": 245, "damper": 6},
        {"test": "sled_push_50m", "date": "2030-01-08", "seconds": 70, "load_kg": 152, "surface": "gym turf"},
    ])
    again = HyroxProfile(**yaml.safe_load(yaml.safe_dump(p.model_dump(mode="json"))))
    assert again == p


@pytest.mark.parametrize("test", ["sled_push_50m", "sled_pull_50m"])
def test_sled_benchmark_needs_surface(test):
    """H20: sled times are only comparable on the same surface."""
    with pytest.raises(ValidationError, match="surface"):
        StationBenchmark(test=test, date=date(2030, 1, 8), seconds=70)


def test_non_sled_benchmark_without_surface_ok():
    b = StationBenchmark(test=BenchmarkTest.ROW_1000M, date=date(2030, 1, 8), seconds=220)
    assert b.surface is None


def test_benchmark_seconds_positive():
    with pytest.raises(ValidationError):
        StationBenchmark(test="ski_1000m", date=date(2030, 1, 8), seconds=0)


def test_unknown_level_rejected():
    with pytest.raises(ValidationError):
        _profile(level="elite")


def test_station_enum_matches_division_data():
    from resilio.core.hyrox.data import stations

    assert [s.value for s in HyroxStation] == [s["key"] for s in stations()]


def _regression_profile() -> AthleteProfile:
    data = yaml.safe_load(REGRESSION_PROFILE.read_text(encoding="utf-8"))
    data.pop("_schema", None)
    return AthleteProfile(**data)


def test_profile_without_hyrox_loads_and_dumps_no_hyrox_key():
    prof = _regression_profile()
    assert prof.hyrox is None
    assert "hyrox" not in prof.model_dump(mode="json")
    assert "hyrox" not in prof.model_dump()


def test_profile_with_hyrox_dumps_it():
    prof = _regression_profile().model_copy(update={"hyrox": _profile()})
    dumped = prof.model_dump(mode="json")
    assert dumped["hyrox"]["level"] == "open"
    assert AthleteProfile(**dumped).hyrox.division == "men_open"


# ------------------------------------------------------------------ HX3: sessions and blocks

from resilio.schemas.hyrox import HyroxSegment, HyroxSession, HyroxTrainingBlock  # noqa: E402

WEEK1 = Path(__file__).parent.parent / "fixtures" / "regression" / "week1.json"


def _session(**kw) -> dict:
    base = {"date": "2030-01-09", "day_of_week": 2, "week_number": 1, "kind": "brick",
            "duration_minutes": 60, "target_rpe": 7, "rounds": 2,
            "segments": [{"segment_type": "run", "distance_m": 1000, "pace_source": "goal_bracket"},
                         {"segment_type": "station", "station": "sled_push", "distance_m": 50,
                          "load_pct_of_race": 100}]}
    base.update(kw)
    return base


def test_session_round_trip():
    s = HyroxSession(**_session())
    assert s.id.startswith("h_")
    assert HyroxSession(**s.model_dump(mode="json")) == s


def test_station_segment_needs_station():
    with pytest.raises(ValidationError, match="station"):
        HyroxSegment(segment_type="station", distance_m=50)


def test_run_segment_cannot_name_a_station():
    with pytest.raises(ValidationError):
        HyroxSegment(segment_type="run", station="sled_push", distance_m=1000)


@pytest.mark.parametrize("rpe", [0, 11])
def test_session_rpe_bounds(rpe):
    with pytest.raises(ValidationError):
        HyroxSession(**_session(target_rpe=rpe))


def test_no_substitution_field():
    assert "substitution" not in HyroxSegment.model_fields  # D5 superseded


def test_block_ordering_and_cap():
    with pytest.raises(ValidationError):
        HyroxTrainingBlock(start_week=5, end_week=4, focus="foundation", hyrox_sessions_per_week=1,
                           allowed_kinds=["technique"])
    with pytest.raises(ValidationError):
        HyroxTrainingBlock(start_week=1, end_week=4, focus="foundation", hyrox_sessions_per_week=4,
                           allowed_kinds=["technique"])


def _week1() -> dict:
    import json

    raw = json.loads(WEEK1.read_text(encoding="utf-8"))["weeks"][0]
    for w in raw["workouts"]:
        w.setdefault("week_number", 1)
    raw["workout_structure_hints"] = {
        "quality": {"max_sessions": 1, "types": ["tempo"]},
        "long_run": {"emphasis": "steady", "pct_range": [25, 35]},
        "intensity_balance": {"low_intensity_pct": 0.85},
    }
    return raw


def test_week_plan_without_hyrox_dumps_no_hyrox_key():
    import json

    from resilio.schemas.plan import WeekPlan

    raw = _week1()
    week = WeekPlan.model_validate(raw)
    assert week.hyrox_sessions == []
    assert "hyrox_sessions" not in week.model_dump(mode="json")


def test_week_plan_with_hyrox_dumps_sessions():
    import json

    from resilio.schemas.plan import WeekPlan

    raw = _week1()
    raw["hyrox_sessions"] = [_session()]
    week = WeekPlan.model_validate(raw)
    assert week.model_dump(mode="json")["hyrox_sessions"][0]["kind"] == "brick"
