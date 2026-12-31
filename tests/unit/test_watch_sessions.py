"""Watch sessions in the coach (2026-12-30): the watch result and its Strava copy count once, a test counts for
nothing, and a new time zone never moves an old session. Made-up athlete, no network."""

from datetime import date, datetime, timedelta, timezone

import pytest
import yaml

from resilio.core import app_sessions
from resilio.core.app_sessions import rebuild_app_activities, save_app_sessions
from resilio.core.metrics import aggregate_daily_load
from resilio.core.repository import RepositoryIO
from resilio.core.workflows import _load_existing_activity_index
from resilio.schemas.activity import LoadCalculation, NormalizedActivity

PRAGUE = {"base": "Europe/Prague", "changes": []}
MOVED = {"base": "Europe/Prague", "changes": [{"from": "2027-01-07T06:00:00Z", "zone": "America/Toronto"}]}
D = date(2026, 12, 30)
FULL = [{"i": 0, "k": "run", "n": "Run", "s": 278}, {"i": 1, "k": "stn", "n": "Wall Balls", "s": 54}]


@pytest.fixture
def repo(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    return RepositoryIO()


def utc(text):
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)


def strava(repo, start="2026-12-30T19:29:09", offset=1, minutes=45, sport="strength", ident="1", load=31.6, name="Evening Workout"):
    """A stored Strava activity: local clock marked UTC in start_time, the real UTC start in created_at."""
    real = utc(start)
    local = real + timedelta(hours=offset)
    a = NormalizedActivity(
        id=f"strava_{ident}", source="strava", sport_type=sport, name=name, date=local.date(), start_time=local,
        duration_minutes=minutes, duration_seconds=minutes * 60 + 13, average_hr=166, max_hr=185, has_hr_data=True,
        created_at=real, updated_at=real, calculated=LoadCalculation(
            activity_id=f"strava_{ident}", duration_minutes=minutes, estimated_rpe=7, sport_type=sport, base_effort_au=57.5,
            systemic_multiplier=0.55, lower_body_multiplier=0.4, systemic_load_au=load, lower_body_load_au=23, session_type="quality"))
    repo.write_yaml(f"data/activities/{local:%Y-%m}/{local:%Y-%m-%d}_{sport}_{local:%H%M}.yaml", a)
    return a


def watch(start="2026-12-30T19:29:07", minutes=45, ident="log_h_1", rpe=7, day=None, steps=FULL, **kw):
    s = utc(start)
    payload = {"v": 1, "steps": steps, **kw.pop("payload", {})}
    return {"id": ident, "planned_session_id": None, "date": str(day or s.date()), "kind": "hyrox", "title": "Gym HYROX 1H", "status": "done",
            "started_at": s.isoformat(), "ended_at": (s + timedelta(minutes=minutes, seconds=18)).isoformat(), "rpe": rpe, "notes": "",
            "source": "watch", "deleted": False, "payload": payload, **kw}


def phone(start, minutes=45, ident="log_h_9", kind="hyrox", day=None, **kw):
    s = utc(start)
    return {**watch(start, minutes, ident, day=day), "kind": kind, "source": "app", "payload": {"duration_seconds": minutes * 60, "items": []}, **kw}


def files(repo):
    root = repo.repo_root / "data/activities"
    return {p.name: yaml.safe_load(p.read_text(encoding="utf-8")) for p in root.glob("**/*.yaml")}


def day(repo, d=D):
    x = aggregate_daily_load(d, repo)
    return x.activity_count, round(x.systemic_load_au, 1)


def run(repo, logs, zones=PRAGUE):
    save_app_sessions(repo, logs, zones)
    return rebuild_app_activities(repo)


BOTH = (1, 64.9)  # HYROX, 45 min at effort 7 (67.7), 278 s of running and 54 s of stations: x 0.959


def test_the_watch_first_then_strava(repo):
    assert run(repo, [watch()]).stored == 1
    assert day(repo) == BOTH
    strava(repo)
    res = rebuild_app_activities(repo)
    assert day(repo) == BOTH and res.removed == 1 and res.earliest_changed == D
    (only,) = files(repo).values()
    assert (only["id"], only["sport_type"], only["average_hr"], only["duration_seconds"], only["perceived_exertion"]) == (
        "strava_1", "hyrox_sim", 166, 45 * 60 + 13, 7)


def test_strava_first_then_the_watch(repo):
    strava(repo)
    assert rebuild_app_activities(repo).earliest_changed is None and day(repo) == (1, 31.6)
    res = run(repo, [watch()])
    assert day(repo) == BOTH and res.earliest_changed == D and res.in_strava == 1
    again = rebuild_app_activities(repo)  # nothing new: nothing to compute again
    assert again.earliest_changed is None and day(repo) == BOTH


def test_no_strava_copy(repo):
    run(repo, [watch()])
    assert day(repo) == BOTH
    assert [f["source"] for f in files(repo).values()] == ["app"]


def test_two_sessions_on_the_same_day(repo):
    strava(repo, "2026-12-30T07:00:03", ident="am")
    strava(repo, "2026-12-30T19:29:09", ident="pm")
    run(repo, [watch("2026-12-30T07:00:01", ident="log_h_1", rpe=5), watch(ident="log_h_2", rpe=9)])
    got = {f["id"]: f["perceived_exertion"] for f in files(repo).values()}
    assert got == {"strava_am": 5, "strava_pm": 9} and day(repo)[0] == 2


def test_two_sessions_on_the_same_day_with_one_strava_copy(repo):
    strava(repo)
    run(repo, [watch("2026-12-30T07:00:00", ident="log_h_1"), watch(ident="log_h_2")])
    assert day(repo) == (2, 129.8)


def test_another_sport_just_before_or_after_is_left_alone(repo):
    strava(repo, "2026-12-30T18:40:00", minutes=45, sport="run", ident="run", load=40, name="Evening Run")
    strava(repo)
    run(repo, [watch()])
    assert {f["id"]: f["sport_type"] for f in files(repo).values()} == {"strava_run": "run", "strava_1": "hyrox_sim"}
    assert day(repo) == (2, 104.9)


def test_a_strava_copy_whose_real_start_is_not_known_still_matches(repo):
    a = strava(repo)
    a.created_at = a.start_time
    repo.write_yaml("data/activities/2026-12/2026-12-30_strength_2029.yaml", a)
    run(repo, [watch()])
    assert day(repo) == BOTH


def test_the_effort_corrected_on_the_phone_counts(repo):
    strava(repo)
    run(repo, [watch()])
    res = run(repo, [watch(rpe=5)])
    assert res.earliest_changed == D and 0 < day(repo)[1] < BOTH[1]


def test_no_effort_uses_the_estimate(repo):
    strava(repo)
    run(repo, [watch(rpe=None)])
    assert day(repo)[0] == 1 and day(repo)[1] > 0


def test_a_removed_watch_log_gives_strava_its_own_numbers_back(repo):
    strava(repo)
    before = files(repo)
    run(repo, [watch()])
    assert files(repo) != before
    res = run(repo, [])
    assert files(repo) == before and res.earliest_changed == D


@pytest.mark.parametrize("copy", [True, False])
def test_a_test_counts_for_nothing_even_in_strava(repo, copy):
    if copy:
        strava(repo)
    run(repo, [watch(payload={"mark": "test"})])
    assert day(repo)[1] == 0
    run(repo, [watch()])
    assert day(repo) == BOTH  # the mark can be taken away again


def test_no_station_times_keeps_the_load(repo):
    run(repo, [watch(payload={"mark": "no_times"})])
    assert day(repo) == BOTH


def test_stations_only_is_the_station_type(repo):
    run(repo, [watch(steps=FULL[1:])])
    assert day(repo) == (1, 50.8)


def test_the_sync_still_knows_the_strava_activity(repo):
    strava(repo)
    run(repo, [watch()])
    ids, _ = _load_existing_activity_index(repo, "data/activities", None)
    assert ids == {"strava_1"}


# ------------------------------------------------------------------ time zones


@pytest.fixture
def pc_in_montreal(monkeypatch):
    """The computer's own clock is on Montreal time."""
    from zoneinfo import ZoneInfo
    monkeypatch.setattr(app_sessions, "_pc_zone", lambda dt: dt.astimezone(ZoneInfo("America/Toronto")))


OLD = [
    phone("2026-12-09T08:26:41", ident="log_h_a"),
    phone("2026-12-01T23:30:00", ident="log_s_late", kind="strength", day="2026-12-02"),  # 00:30 in Prague
    watch("2026-12-30T19:29:07"),
]


def _hevy(repo, start):
    from resilio.core.lifting.store import LiftingStore
    from resilio.schemas.lifting import HevyWorkout
    s = utc(start)
    LiftingStore(repo.repo_root / "data/lifting").save_workout(
        HevyWorkout(id="hevy-1", title="Upper", start_time=s, end_time=s + timedelta(minutes=50)))


def test_moving_to_montreal_changes_no_old_session(repo, pc_in_montreal):
    strava(repo, "2026-12-09T08:27:00", ident="gym")
    _hevy(repo, "2026-11-30T23:30:00")  # 00:30 on Dec 1 in Prague
    run(repo, OLD, PRAGUE)
    before = files(repo)
    assert date(2026, 12, 1) in {date.fromisoformat(f["date"]) for f in before.values()}
    res = run(repo, OLD, MOVED)
    assert files(repo) == before and (res.added, res.updated, res.removed, res.earliest_changed) == (0, 0, 0, None)


def test_after_the_move_montreal_sessions_match_their_strava_copy_and_day(repo, pc_in_montreal):
    strava(repo, "2027-01-12T01:30:05", offset=-5, ident="mtl")  # 20:30 on Jan 11 in Montreal
    run(repo, [watch("2027-01-12T01:30:00", day="2027-01-11")], MOVED)
    assert day(repo, date(2027, 1, 11)) == BOTH and day(repo, date(2027, 1, 12))[0] == 0


def test_the_zones_are_kept_when_a_later_read_has_none(repo, pc_in_montreal):
    run(repo, OLD, MOVED)
    before = files(repo)
    save_app_sessions(repo, OLD)
    rebuild_app_activities(repo)
    assert files(repo) == before


# ------------------------------------------------------------------ reading the app, writing the plan


class FakeDb:
    def __init__(self, **tables):
        self.tables, self.asked = tables, {}

    def select(self, table, params):
        self.asked[table] = params
        return self.tables.get(table, [])


def test_the_watch_logs_and_the_zones_are_read_from_the_app():
    from resilio.core.applink.logs import fetch_app_session_logs, fetch_zones
    row = {"id": "a", "timezone": "Europe/Prague", "time_zones": MOVED["changes"]}
    db = FakeDb(athletes=[row])
    fetch_app_session_logs(db, "a")
    assert db.asked["session_logs"]["source"] == "in.(app,watch)"
    assert fetch_zones(db, "a") == MOVED
    assert fetch_zones(FakeDb(athletes=[{"timezone": "Europe/Prague"}]), "a") == PRAGUE
    assert fetch_zones(FakeDb(), "a") is None


def test_a_test_adds_no_exercise_to_the_lifting_history():
    from resilio.core.applink.logs import log_to_workout
    items = [{"segment_type": "exercise", "done": True, "label": "Row", "weight_kg": 40, "reps": 8}]
    assert log_to_workout(phone("2026-12-30T19:00:00", payload={"items": items})) is not None
    assert log_to_workout(phone("2026-12-30T19:00:00", payload={"items": items, "mark": "test"})) is None


@pytest.mark.parametrize("kind,choice,want", [
    ("full_sim", None, True), ("half_sim", None, True), ("brick", None, False), ("technique", None, False),
    ("station_capacity", None, False), ("full_sim", False, False), ("erg_threshold", True, True),
])
def test_roxzone_is_on_for_simulations_unless_the_plan_says_otherwise(kind, choice, want):
    from resilio.core.applink.push import plan_rows
    from resilio.schemas.hyrox import HyroxSession
    s = HyroxSession(date=D, day_of_week=2, week_number=1, kind=kind, duration_minutes=60, target_rpe=6, roxzone=choice)
    h = s.model_dump(mode="json")
    plan = {"id": "p", "weeks": [{"week_number": 1, "start_date": "2026-12-28", "end_date": "2027-01-03", "phase": "base", "hyrox_sessions": [h]}]}
    assert plan_rows(plan, "a", "now")["sessions"][0]["payload"]["roxzone"] is want
    assert h["roxzone"] is choice  # the coach's own plan is not touched
