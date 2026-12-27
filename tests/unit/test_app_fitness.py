"""`resilio app fitness` (docs/design/hyrox-ui/scores/phase-3-fitness.md): today's fitness_inputs row for the app's
Fitness score: the running estimate, its race time at the goal's distance, the second-highest max heart rate."""

from __future__ import annotations

from datetime import date, timedelta

import pytest

from resilio.core.applink.client import AppLinkError
from resilio.schemas.profile import AthleteProfile, ConflictPolicy, Goal, GoalType, RunningPriority, TrainingConstraints

TODAY = date(2026, 12, 27)


def _profile(goal: GoalType = GoalType.HYROX) -> AthleteProfile:
    return AthleteProfile(
        name="Simon", created_at="2026-01-01", age=24,
        constraints=TrainingConstraints(min_run_days_per_week=3, max_run_days_per_week=5),
        goal=Goal(type=goal), running_priority=RunningPriority.EQUAL, conflict_policy=ConflictPolicy.ASK_EACH_TIME,
    )


class FitDb:
    def __init__(self, fail: bool = False):
        self.fail = fail
        self.upserts: list[tuple[str, list[dict], str]] = []

    def upsert(self, table, rows, on_conflict):
        if self.fail:
            raise AppLinkError("network", "unreachable")
        self.upserts.append((table, rows, on_conflict))
        return len(rows)


# ---------------------------------------------------------------- pure parts

@pytest.mark.parametrize("goal, expected", [
    ("5k", "5k"), ("10k", "10k"), ("half_marathon", "half_marathon"), ("marathon", "marathon"),
    ("hyrox", "10k"), ("general_fitness", "10k"), (None, "10k"),
])
def test_race_distance_is_the_goals_or_10k(goal, expected):
    from resilio.core.applink.fitness import race_distance

    assert race_distance(goal) == expected


def test_race_time_reads_the_vdot_table_and_interpolates_between_its_rows():
    from resilio.core.applink.fitness import race_time_s
    from resilio.core.vdot.tables import VDOT_BY_VALUE

    assert race_time_s(48, "10k") == VDOT_BY_VALUE[48].ten_k_seconds
    assert race_time_s(45, "marathon") == VDOT_BY_VALUE[45].marathon_seconds
    lo, hi = VDOT_BY_VALUE[45].five_k_seconds, VDOT_BY_VALUE[48].five_k_seconds
    assert race_time_s(46, "5k") == round(lo + (hi - lo) / 3)


def test_max_hr_is_the_second_highest_session_max_of_12_months():
    from resilio.core.applink.fitness import second_max_hr

    d = lambda n: TODAY - timedelta(days=n)  # noqa: E731
    sessions = [
        (d(5), 231.0),    # sensor spike, out of range
        (d(10), 201.0),   # single high: ignored
        (d(20), 196.4),   # second highest → this one
        (d(30), 180.0),
        (d(400), 210.0),  # older than 12 months
        (d(3), None),     # no heart rate
        (d(2), 110.0),    # below 120
    ]
    assert second_max_hr(sessions, TODAY) == (196, d(20))


def test_max_hr_needs_three_sessions_with_heart_rate():
    from resilio.core.applink.fitness import second_max_hr

    two = [(TODAY - timedelta(days=1), 190.0), (TODAY - timedelta(days=2), 185.0), (TODAY - timedelta(days=3), None)]
    assert second_max_hr(two, TODAY) is None
    assert second_max_hr(two + [(TODAY - timedelta(days=4), 170.0)], TODAY) == (185, TODAY - timedelta(days=2))


def test_the_row_matches_the_table():
    from resilio.core.applink.fitness import fitness_row, race_time_s

    row = fitness_row("A", TODAY, 46, "medium", "10k", (196, date(2026, 12, 6)), "2026-12-27T09:00:00+00:00")
    assert row == {
        "athlete_id": "A", "day": "2026-12-27", "vdot": 46, "confidence": "medium", "source": "coach_estimate",
        "race_distance": "10k", "race_time_s": row["race_time_s"], "max_hr": 196, "max_hr_day": "2026-12-06",
        "updated_at": "2026-12-27T09:00:00+00:00",
    }
    assert row["race_time_s"] == race_time_s(46, "10k")
    assert fitness_row("A", TODAY, 46, "low", "5k", None, "t")["max_hr"] is None


# ---------------------------------------------------------------- api


@pytest.fixture
def api(monkeypatch):
    from resilio.api import app as api
    from resilio.schemas.vdot import ConfidenceLevel, VDOTEstimate

    db = FitDb()
    monkeypatch.setattr(api, "_connect", lambda: (db, "A"))
    monkeypatch.setattr(api, "_load_profile", lambda: _profile())
    monkeypatch.setattr(api, "_vdot_estimate", lambda: VDOTEstimate(estimated_vdot=46, confidence=ConfidenceLevel.MEDIUM, source="tempo"))
    monkeypatch.setattr(api, "_hr_sessions", lambda: [
        (TODAY - timedelta(days=21), 199.0), (TODAY - timedelta(days=30), 196.0), (TODAY - timedelta(days=40), 180.0)])
    api._test_db = db
    return api


def test_app_fitness_writes_todays_row(api):
    r = api.app_fitness(today=TODAY)
    assert not api.is_app_error(r)
    table, rows, conflict = api._test_db.upserts[0]
    assert (table, conflict) == ("fitness_inputs", "athlete_id,day")
    assert rows[0]["day"] == "2026-12-27" and rows[0]["vdot"] == 46 and rows[0]["race_distance"] == "10k"
    assert rows[0]["max_hr"] == 196 and rows[0]["max_hr_day"] == "2026-11-27"
    assert r["row"] == rows[0]
    assert "VO2max estimate 46" in r["message"] and "10 km" in r["message"]


def test_app_fitness_without_an_estimate_writes_nothing_and_says_why(api, monkeypatch):
    from resilio.api.vdot import VDOTError

    monkeypatch.setattr(api, "_vdot_estimate", lambda: VDOTError("not_found", "No running activities found."))
    r = api.app_fitness(today=TODAY)
    assert api.is_app_error(r)
    assert r.error_type == "insufficient_data"
    assert "No running activities found." in r.message
    assert api._test_db.upserts == []


def test_app_fitness_reports_an_unreachable_app(api):
    api._test_db.fail = True
    r = api.app_fitness(today=TODAY)
    assert api.is_app_error(r) and r.error_type == "network"


def test_app_fitness_uses_the_goal_distance(api, monkeypatch):
    monkeypatch.setattr(api, "_load_profile", lambda: _profile(GoalType.HALF_MARATHON))
    api.app_fitness(today=TODAY)
    assert api._test_db.upserts[0][1][0]["race_distance"] == "half_marathon"


# ---------------------------------------------------------------- push + CLI


def test_app_push_runs_fitness_and_a_fitness_failure_never_blocks_it(monkeypatch):
    from typer.testing import CliRunner

    from resilio.api import app as api
    from resilio.cli.commands import app as cli
    from resilio.core.applink.push import AppPushReport

    report = AppPushReport(plan_id="p", weeks=[2], sessions_upserted=3, by_week={2: {"run": 2, "strength": 1, "hyrox": 0}})
    monkeypatch.setattr(api, "push_to_app", lambda **kw: report)
    calls: list[int] = []

    def boom(**kw):
        calls.append(1)
        return api.AppError("network", "unreachable")

    monkeypatch.setattr(api, "app_fitness", boom)
    out = CliRunner().invoke(cli.app, ["push", "--week", "2"])
    assert out.exit_code == 0, out.output
    assert calls == [1]
    assert "Fitness not updated: unreachable" in out.output

    calls.clear()
    out = CliRunner().invoke(cli.app, ["push", "--week", "2", "--dry-run"])
    assert out.exit_code == 0 and calls == []


def test_cli_app_fitness(monkeypatch):
    from typer.testing import CliRunner

    from resilio.api import app as api
    from resilio.cli.commands import app as cli

    monkeypatch.setattr(api, "app_fitness", lambda **kw: {"row": {}, "message": "Fitness sent to the app: VO2max estimate 46"})
    out = CliRunner().invoke(cli.app, ["fitness"])
    assert out.exit_code == 0 and "VO2max estimate 46" in out.output
