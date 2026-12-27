"""App profile pull (docs/design/hyrox-ui/scores/phase-2-profile.md): the app's Profile tab → profile.yaml, the
two availability helpers, `profile set` updating the app, the goal headline in plan_meta and the Sunday gate rules."""

from __future__ import annotations

import pytest

from resilio.core.applink.client import AppLinkError
from resilio.schemas.profile import (
    AthleteProfile, ConflictPolicy, Goal, GoalType, RunningPriority, TrainingConstraints, Weekday,
)

NOW = "2026-12-27T09:00:00+00:00"
ALL = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]


def _profile(**kw) -> AthleteProfile:
    base = dict(
        name="Simon", created_at="2026-01-01", age=24,
        constraints=TrainingConstraints(min_run_days_per_week=4, max_run_days_per_week=5, max_time_per_session_minutes=100),
        goal=Goal(type=GoalType.GENERAL_FITNESS),
        running_priority=RunningPriority.EQUAL, conflict_policy=ConflictPolicy.ASK_EACH_TIME,
    )
    base.update(kw)
    return AthleteProfile(**base)


class ProfileDb:
    """Fake athlete_profile table (one row per athlete) and body_weights (newest first, as asked)."""

    def __init__(self, row=None, fail=False, weights=None):
        self.row = row
        self.fail = fail
        self.weights = weights or []
        self.upserts: list[dict] = []

    def select(self, table, params):
        if self.fail:
            raise AppLinkError("network", "unreachable")
        if table == "body_weights":
            assert params.get("order") == "day.desc" and params.get("limit") == "1"
            return sorted(self.weights, key=lambda w: w["day"], reverse=True)[:1]
        assert table == "athlete_profile"
        return [dict(self.row)] if self.row else []

    def upsert(self, table, rows, on_conflict):
        if self.fail:
            raise AppLinkError("network", "unreachable")
        assert table == "athlete_profile" and on_conflict == "athlete_id"
        self.upserts.append(dict(rows[0]))
        self.row = {**(self.row or {}), **rows[0]}
        return 1


def _row(**kw):
    row = dict(athlete_id="A", birth_date="1996-03-01", weight_unit="kg", train_days=["monday", "tuesday", "thursday", "friday", "saturday"],
               max_session_min=90, training_place="gym", injury="", updated_at=NOW)
    row.update(kw)
    return row


# ---------------------------------------------------------------- helpers

def test_effective_run_days_off_is_the_union():
    from resilio.core.availability import effective_run_days_off

    c = TrainingConstraints(min_run_days_per_week=3, max_run_days_per_week=5,
                            unavailable_run_days=[Weekday.TUESDAY], app_rest_days=[Weekday.SUNDAY, Weekday.TUESDAY])
    assert effective_run_days_off(c) == [Weekday.TUESDAY, Weekday.SUNDAY]
    assert effective_run_days_off(TrainingConstraints(min_run_days_per_week=3, max_run_days_per_week=5)) == []


def test_effective_gym_days_drops_rest_days_and_keeps_order():
    from resilio.core.availability import effective_gym_days

    assert effective_gym_days(["monday", "wednesday", "friday"], [Weekday.WEDNESDAY, "sunday"]) == ["monday", "friday"]
    assert effective_gym_days(["monday"], []) == ["monday"]


def test_days_problem_names_the_missing_days():
    from resilio.core.availability import days_problem

    c = TrainingConstraints(min_run_days_per_week=4, max_run_days_per_week=5,
                            unavailable_run_days=[Weekday.MONDAY], app_rest_days=[Weekday.SATURDAY, Weekday.SUNDAY, Weekday.WEDNESDAY])
    msg = days_problem(_profile(constraints=c))
    assert msg is not None
    assert "3 run days" in msg and "at least 4" in msg
    assert "monday, wednesday, saturday, sunday" in msg.lower()
    assert days_problem(_profile()) is None


def test_plan_schedule_and_constraint_checks_use_the_effective_days():
    from resilio.core.profile import validate_constraints

    c = TrainingConstraints(min_run_days_per_week=4, max_run_days_per_week=5,
                            app_rest_days=[Weekday.MONDAY, Weekday.TUESDAY, Weekday.WEDNESDAY, Weekday.THURSDAY])
    res = validate_constraints(c, Goal(type=GoalType.GENERAL_FITNESS))
    assert any("Insufficient available run days (3)" in e.message for e in res.errors)


# ---------------------------------------------------------------- pull

def test_pull_with_no_row_creates_it_from_the_coach_profile():
    from resilio.core.applink.profile import pull_profile

    db = ProfileDb()
    res = pull_profile(db, "A", _profile(), lifting_days={"monday"}, now=NOW)
    assert res.created is True
    assert db.upserts == [{
        "athlete_id": "A", "birth_date": None, "train_days": ALL, "max_session_min": 100, "training_place": None, "injury": "", "updated_at": NOW,
    }]
    assert res.profile.age == 24
    assert any("place" in n.lower() for n in res.notes)


def test_first_row_days_are_run_or_lift_days():
    from resilio.core.applink.profile import pull_profile

    c = TrainingConstraints(min_run_days_per_week=2, max_run_days_per_week=3,
                            unavailable_run_days=[Weekday.MONDAY, Weekday.TUESDAY, Weekday.SUNDAY], max_time_per_session_minutes=240)
    db = ProfileDb()
    pull_profile(db, "A", _profile(constraints=c, age=None, birth_date="2002-05-10"), lifting_days={"tuesday"}, now=NOW)
    row = db.upserts[0]
    assert row["birth_date"] == "2002-05-10"  # a coach birthday goes to the app
    assert row["train_days"] == ["tuesday", "wednesday", "thursday", "friday", "saturday"]
    assert row["max_session_min"] == 180  # clipped to the app's 30-180


def test_pull_with_a_full_row_copies_it_into_the_profile():
    from resilio.core.applink.profile import pull_profile

    db = ProfileDb(_row(injury="Left knee, sore since Monday", training_place="hyrox"))
    res = pull_profile(db, "A", _profile(), lifting_days=set(), now=NOW)
    p = res.profile
    assert res.created is False and db.upserts == []
    assert p.birth_date == "1996-03-01"
    assert p.age == 30  # worked out from the birthday on the day of the pull (27 Dec 2026)
    assert p.constraints.max_time_per_session_minutes == 90
    assert p.constraints.app_rest_days == [Weekday.WEDNESDAY, Weekday.SUNDAY]
    assert p.constraints.unavailable_run_days == []  # never overwritten
    assert p.training_place == "hyrox"
    assert p.current_injury == "Left knee, sore since Monday"


def test_empty_app_fields_never_erase_coach_values_but_an_empty_injury_clears_it():
    from resilio.core.applink.profile import pull_profile

    before = _profile(training_place="gym", current_injury="old knee",
                      constraints=TrainingConstraints(min_run_days_per_week=4, max_run_days_per_week=5,
                                                      max_time_per_session_minutes=100, app_rest_days=[Weekday.SUNDAY]))
    db = ProfileDb(_row(birth_date=None, train_days=None, max_session_min=None, training_place=None, injury="  "))
    p = pull_profile(db, "A", before, lifting_days=set(), now=NOW).profile
    assert p.age == 24 and p.birth_date is None
    assert p.constraints.max_time_per_session_minutes == 100
    assert p.constraints.app_rest_days == [Weekday.SUNDAY]
    assert p.training_place == "gym"
    assert p.current_injury is None  # empty in the app = none


def test_pull_copies_the_newest_body_weight_with_its_day():
    from resilio.core.applink.profile import pull_profile

    db = ProfileDb(_row(), weights=[{"day": "2026-12-01", "kg": "80.00"}, {"day": "2026-12-27", "kg": "74.84"}])
    res = pull_profile(db, "A", _profile(), lifting_days=set(), now=NOW)
    assert res.profile.body_weight_kg == 74.84
    assert res.profile.body_weight_day == "2026-12-27"
    assert "body weight" in res.changes
    again = pull_profile(db, "A", res.profile, lifting_days=set(), now=NOW)
    assert "body weight" not in again.changes


def test_no_body_weight_in_the_app_keeps_the_coach_value_and_stays_out_of_the_yaml():
    from resilio.core.applink.profile import pull_profile

    p = pull_profile(ProfileDb(_row()), "A", _profile(body_weight_kg=79.5, body_weight_day="2026-11-01"),
                     lifting_days=set(), now=NOW).profile
    assert (p.body_weight_kg, p.body_weight_day) == (79.5, "2026-11-01")
    dumped = _profile().model_dump(mode="json")
    assert "body_weight_kg" not in dumped and "body_weight_day" not in dumped


def test_a_new_app_row_still_brings_the_body_weight():
    from resilio.core.applink.profile import pull_profile

    res = pull_profile(ProfileDb(weights=[{"day": "2026-12-27", "kg": 75}]), "A", _profile(), lifting_days=set(), now=NOW)
    assert res.created is True and res.profile.body_weight_kg == 75.0


def test_pull_unreachable_raises_and_api_keeps_the_last_copy(monkeypatch, tmp_path):
    from resilio.core.applink.profile import pull_profile

    with pytest.raises(AppLinkError):
        pull_profile(ProfileDb(fail=True), "A", _profile(), lifting_days=set(), now=NOW)

    from resilio.api import app as api

    monkeypatch.setattr(api, "_connect", lambda: (ProfileDb(fail=True), "A"))
    saved = []
    monkeypatch.setattr(api, "_save_profile", lambda p: saved.append(p))
    monkeypatch.setattr(api, "_load_profile", lambda: _profile())
    out = api.pull_app_profile()
    assert api.is_app_error(out)
    assert saved == []


def test_api_pull_saves_and_reports(monkeypatch):
    from resilio.api import app as api

    db = ProfileDb(_row(train_days=["monday"]))
    saved = []
    monkeypatch.setattr(api, "_connect", lambda: (db, "A"))
    monkeypatch.setattr(api, "_load_profile", lambda: _profile())
    monkeypatch.setattr(api, "_save_profile", lambda p: saved.append(p))
    monkeypatch.setattr(api, "_lifting_days", lambda: set())
    out = api.pull_app_profile()
    assert not api.is_app_error(out)
    assert saved and saved[0].birth_date == "1996-03-01" and saved[0].age is not None
    assert out["created"] is False
    assert out["warnings"] and "1 run day" in out["warnings"][0]  # min 4 run days, one day left


# ---------------------------------------------------------------- profile set → app

def test_age_follows_the_birthday_every_pull():
    from resilio.core.applink.profile import age_on

    assert age_on("1996-03-01", "2026-12-27") == 30
    assert age_on("1996-12-28", "2026-12-27") == 29
    assert age_on("2004-02-29", "2027-02-28") == 22


def test_push_profile_fields_upserts_only_the_given_columns():
    from resilio.core.applink.profile import push_profile_fields

    db = ProfileDb(_row())
    push_profile_fields(db, "A", {"birth_date": "1996-03-01"}, now=NOW)
    assert db.upserts == [{"athlete_id": "A", "birth_date": "1996-03-01", "updated_at": NOW}]
    push_profile_fields(db, "A", {"max_session_min": 240}, now=NOW)
    assert db.upserts[-1]["max_session_min"] == 180


def test_profile_set_updates_the_app_or_says_the_next_pull_wins(monkeypatch):
    from resilio.api import app as api

    db = ProfileDb(_row())
    monkeypatch.setattr(api, "_connect", lambda: (db, "A"))
    assert api.push_app_profile_fields(birth_date="1996-03-01", max_session_minutes=None) == {"ok": True, "message": "The app profile was updated too."}
    assert db.upserts[-1] == {"athlete_id": "A", "birth_date": "1996-03-01", "updated_at": db.upserts[-1]["updated_at"]}
    monkeypatch.setattr(api, "_connect", lambda: (ProfileDb(fail=True), "A"))
    out = api.push_app_profile_fields(birth_date=None, max_session_minutes=90)
    assert out["ok"] is False
    assert "replaced by the app's value at the next pull" in out["message"]
    assert api.push_app_profile_fields(birth_date=None, max_session_minutes=None) is None


# ---------------------------------------------------------------- goal headline

def test_goal_headline_reaches_plan_meta():
    from resilio.core.applink.push import plan_rows

    plan = {"id": "p1", "goal": {"type": "hyrox", "target_date": "2027-04-17"}, "phases": [], "weeks": []}
    rows = plan_rows(plan, "A", NOW, headline="First HYROX, Men Doubles")
    assert rows["meta"]["goal"]["headline"] == "First HYROX, Men Doubles"
    assert "headline" not in plan_rows(plan, "A", NOW)["meta"]["goal"]
    assert Goal(type=GoalType.HYROX, headline="First HYROX").headline == "First HYROX"


# ---------------------------------------------------------------- Sunday gate

@pytest.fixture
def gate():
    import importlib.util
    import sys
    from pathlib import Path

    path = Path(__file__).resolve().parents[2] / "scripts" / "automation" / "weekly_gate.py"
    spec = importlib.util.spec_from_file_location("weekly_gate_profile", path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules["weekly_gate_profile"] = mod
    spec.loader.exec_module(mod)
    return mod


def _pdict(**kw):
    return _profile(**kw).model_dump(mode="json")


def test_gate_injury_blocks_whatever_the_words(gate):
    b = gate.profile_blockers(_pdict(current_injury="a bit tight, nothing serious"))
    assert b == ["You reported an injury (a bit tight, nothing serious). Plan this week with your coach in chat."]
    assert gate.profile_blockers(_pdict(current_injury=None)) == []
    assert gate.profile_blockers(_pdict(current_injury="   ")) == []


def test_gate_hyrox_goal_with_a_normal_gym_stops(gate):
    p = _pdict(goal=Goal(type=GoalType.HYROX, target_date="2027-04-17"), training_place="gym")
    assert gate.profile_blockers(p) == ["Your plan needs HYROX equipment, but your profile says Normal gym."]
    assert gate.profile_blockers(_pdict(goal=Goal(type=GoalType.HYROX, target_date="2027-04-17"), training_place="hyrox")) == []
    assert gate.profile_blockers(_pdict(training_place="gym")) == []  # not a HYROX goal


def test_gate_too_few_days_stops(gate):
    c = TrainingConstraints(min_run_days_per_week=4, max_run_days_per_week=5,
                            app_rest_days=[Weekday.MONDAY, Weekday.TUESDAY, Weekday.WEDNESDAY, Weekday.THURSDAY])
    b = gate.profile_blockers(_pdict(constraints=c))
    assert len(b) == 1 and "3 run days" in b[0]


def test_lifting_validation_uses_gym_days_minus_app_rest_days(monkeypatch):
    from resilio.api import lifting as lift_api
    from resilio.schemas.lifting import LiftingProfile

    monkeypatch.setattr(lift_api, "_lifting_profile", lambda: LiftingProfile(gym_days=["monday", "wednesday"], optional_days=["saturday"]))
    monkeypatch.setattr(lift_api, "_app_rest_days", lambda: [Weekday.WEDNESDAY, Weekday.SATURDAY])
    lp = lift_api._effective_lifting_profile()
    assert lp.gym_days == ["monday"] and lp.optional_days == []
    monkeypatch.setattr(lift_api, "_app_rest_days", lambda: [])
    assert lift_api._effective_lifting_profile().gym_days == ["monday", "wednesday"]


def test_profile_set_birth_date_sets_the_age_and_sends_the_birthday(monkeypatch):
    from typer.testing import CliRunner

    from resilio.cli.commands import profile as cli

    got = {}
    monkeypatch.setattr(cli, "update_profile", lambda **f: got.update(f) or _profile(age=f.get("age"), birth_date=f.get("birth_date")))
    sent = {}
    import resilio.api.app as api

    monkeypatch.setattr(api, "push_app_profile_fields", lambda **f: sent.update(f) or {"ok": True, "message": "The app profile was updated too."})
    r = CliRunner().invoke(cli.app, ["set", "--birth-date", "2002-05-10"])
    assert r.exit_code == 0, r.output
    assert got["birth_date"] == "2002-05-10" and 13 <= got["age"] <= 100
    assert sent == {"birth_date": "2002-05-10", "max_session_minutes": None}
    assert "The app profile was updated too." in r.output
    bad = CliRunner().invoke(cli.app, ["set", "--birth-date", "2020-01-01"])
    assert bad.exit_code == 5
