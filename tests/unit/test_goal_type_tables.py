"""R2 (HYROX spec 2026-11-28): every GoalType value must work in every goal-keyed table.

A new goal type without explicit entries fails here, so it cannot break lookups at run time.
Tables that use ``.get`` with a deliberate default are listed in DOCUMENTED_DEFAULTS instead.
"""

import pytest

from resilio.cli.commands import goal as goal_cmd
from resilio.core import plan as core_plan
from resilio.core import workflows
from resilio.core.validation import validation
from resilio.schemas.plan import GoalType as PlanGoalType
from resilio.schemas.profile import GoalType as ProfileGoalType

ALL_GOALS = [g.value for g in ProfileGoalType]
RACE_GOALS = [g for g in ALL_GOALS if g != "general_fitness"]

# Lookups that intentionally fall back to a default (documented next to the table).
DOCUMENTED_DEFAULTS = {
    "core/guardrails/volume.py goal_adjustments": "unknown goals use factor 1.0",
    "core/guardrails/recovery.py race_distance branches": "no race-distance recovery rule -> default branch",
    "dashboard/read_model.py distance_km": "non-distance goals show no distance",
}


def test_both_goal_enums_have_the_same_values():
    assert sorted(ALL_GOALS) == sorted(g.value for g in PlanGoalType)


def test_hyrox_is_a_goal_type():
    assert "hyrox" in ALL_GOALS


@pytest.mark.parametrize("goal", ALL_GOALS)
def test_minimum_weeks(goal):
    assert core_plan._get_minimum_weeks(PlanGoalType(goal)) >= 1


@pytest.mark.parametrize("goal", RACE_GOALS)
def test_phase_percentages_sum_to_one(goal):
    pct = core_plan._get_phase_percentages(PlanGoalType(goal), 16)
    assert set(pct) == {"base", "build", "peak", "taper"}
    assert sum(pct.values()) == pytest.approx(1.0)


@pytest.mark.parametrize("goal", ALL_GOALS)
def test_default_horizon(goal):
    assert goal_cmd.DEFAULT_HORIZON_WEEKS[goal] > 0


@pytest.mark.parametrize("goal", ALL_GOALS)
def test_valid_race_types(goal):
    assert goal in goal_cmd.VALID_RACE_TYPES


@pytest.mark.parametrize("goal", RACE_GOALS)
def test_phase_standards(goal):
    assert set(validation.PHASE_STANDARDS[goal]) == {"base", "build", "peak", "taper"}


@pytest.mark.parametrize("goal", RACE_GOALS)
def test_typical_training_duration(goal):
    lo, hi = validation.TYPICAL_TRAINING_DURATION[goal].split(" ")[0].split("-")
    assert 0 < int(lo) <= int(hi)


@pytest.mark.parametrize("goal", RACE_GOALS)
def test_recommended_ctl_or_explicitly_exempt(goal):
    assert goal in validation.RECOMMENDED_CTL or goal in validation.NO_CTL_TARGET_GOALS


@pytest.mark.parametrize("goal", ALL_GOALS)
def test_goal_distance_for_volume_model(goal):
    assert workflows.GOAL_DISTANCE_KM[PlanGoalType(goal)] > 0


def test_hyrox_entries():
    assert core_plan._get_minimum_weeks(PlanGoalType.HYROX) == 8
    assert core_plan._get_phase_percentages(PlanGoalType.HYROX, 16) == {
        "base": 0.25, "build": 0.375, "peak": 0.25, "taper": 0.125}
    assert goal_cmd.DEFAULT_HORIZON_WEEKS["hyrox"] == 16
    assert validation.PHASE_STANDARDS["hyrox"] == {
        "base": (3, 4), "build": (4, 6), "peak": (2, 4), "taper": (1, 2)}
    assert validation.TYPICAL_TRAINING_DURATION["hyrox"] == "12-16 weeks"
    assert "hyrox" in validation.NO_CTL_TARGET_GOALS


def test_existing_values_unchanged():
    assert goal_cmd.DEFAULT_HORIZON_WEEKS == {
        "general_fitness": 4, "5k": 8, "10k": 12, "half_marathon": 16, "marathon": 20, "hyrox": 16}
    assert validation.RECOMMENDED_CTL == {"5k": 35.0, "10k": 40.0, "half_marathon": 50.0, "marathon": 60.0}
    assert workflows.GOAL_DISTANCE_KM[PlanGoalType.MARATHON] == 42.2
    assert workflows.GOAL_DISTANCE_KM[PlanGoalType.GENERAL_FITNESS] == 10.0


def test_goal_division_omitted_when_absent():
    from resilio.schemas.profile import Goal

    assert "division" not in Goal(type="10k").model_dump(mode="json")
    assert Goal(type="hyrox", division="men_open").model_dump(mode="json")["division"] == "men_open"
