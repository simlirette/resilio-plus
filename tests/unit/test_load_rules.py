"""Load rules (athlete, 2026-12-31): the 15 % cut is for real interval runs only, and a HYROX session is weighted by
its minutes of running and stations. Made-up athlete, no network."""

from datetime import date, datetime, timedelta, timezone

import pytest
import yaml

from resilio.core.app_sessions import rebuild_app_activities, save_app_sessions
from resilio.core.hyrox import prescription as px
from resilio.core.load import calculate_base_effort_tss, compute_load
from resilio.core.repository import RepositoryIO
from resilio.core.workflows import planned_interval_run, recompute_loads
from resilio.schemas.activity import NormalizedActivity
from resilio.schemas.hyrox import HyroxSession

D = date(2030, 1, 9)
UTC0 = {"base": "UTC", "changes": []}


@pytest.fixture
def repo(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    return RepositoryIO()


def act(sport="run", name="Morning Run", minutes=60, **kw):
    now = datetime(2030, 1, 9, 7, tzinfo=timezone.utc)
    return NormalizedActivity(**{**dict(id="a1", source="strava", sport_type=sport, name=name, date=D, start_time=now, duration_minutes=minutes,
                                        duration_seconds=minutes * 60, created_at=now, updated_at=now), **kw})


def base(rpe, minutes=60):
    return calculate_base_effort_tss(rpe, minutes)


# ------------------------------------------------------------------ rule 1: the 15 % cut


@pytest.mark.parametrize("name", ["6 x 800 m", "8x400m track", "5 × 1 km", "Intervals", "Hill Repeats", "Cruise intervals", "Fartlek"])
def test_a_run_named_as_intervals_gets_the_cut(name):
    load = compute_load(act(name=name), 8)
    assert load.base_effort_au == round(base(8) * 0.85, 1)
    assert any("-15%" in a for a in load.multiplier_adjustments)


@pytest.mark.parametrize(("sport", "name", "rpe", "kw"), [
    ("run", "Morning Run", 7, {}),                              # a tempo run is continuous
    ("run", "Tempo with the group", 8, {"workout_type": 3}),    # Strava's "workout" flag says nothing about rest
    ("run", "Half marathon", 9, {"workout_type": 1}),
    ("run", "Race, 10 x 1 km loops", 9, {"workout_type": 1}),   # a race is a race
    ("run", "Recovery and prep", 3, {}),                        # "rep" inside a word
    ("run", "Run with Alex @ the park", 4, {}),
    ("strength", "Push", 8, {}),
    ("strength", "Squat 5x5", 8, {}),
    ("hyrox_station", "HYROX intervals", 8, {}),
    ("climb", "Bouldering 4x4", 7, {}),
])
def test_everything_else_keeps_its_full_load(sport, name, rpe, kw):
    load = compute_load(act(sport, name, **kw), rpe)
    assert load.base_effort_au == base(rpe)
    assert not any("-15%" in a for a in load.multiplier_adjustments)


def test_the_plan_says_it_is_an_interval_run():
    assert compute_load(act(planned_intervals=True), 8).base_effort_au == round(base(8) * 0.85, 1)
    assert compute_load(act(planned_intervals=True), 4).base_effort_au == base(4)  # the warm-up jog of that day
    assert compute_load(act("strength", "Push", planned_intervals=True), 8).base_effort_au == base(8)


def plan(repo, workouts=(), hyrox=()):
    repo.write_yaml("data/plans/current_plan.yaml", {"weeks": [{"week_number": 1, "workouts": list(workouts), "hyrox_sessions": list(hyrox)}]})


def test_interval_day_comes_from_the_plan(repo):
    assert planned_interval_run(act(), repo) is False  # no plan at all
    plan(repo, [{"id": "w_1", "date": "2030-01-09", "workout_type": "intervals"}, {"id": "w_2", "date": "2030-01-10", "workout_type": "tempo"}])
    assert planned_interval_run(act(), repo) is True
    assert planned_interval_run(act("strength", "Push"), repo) is False
    assert planned_interval_run(act(date=date(2030, 1, 10)), repo) is False


# ------------------------------------------------------------------ rule 2: minutes of running and stations


def step(k, s):
    return {"i": 0, "k": k, "n": k, "s": s}


def hyrox_log(payload, source="watch", ident="log_h_1", planned=None, minutes=60, **kw):
    start = datetime(2030, 1, 9, 17, tzinfo=timezone.utc)
    return {"id": ident, "planned_session_id": planned, "date": "2030-01-09", "kind": "hyrox", "title": "HYROX", "status": "done",
            "started_at": start.isoformat(), "ended_at": (start + timedelta(minutes=minutes)).isoformat(), "rpe": 7, "notes": "",
            "source": source, "deleted": False, "payload": payload, **kw}


def stored(repo):
    (f,) = (repo.repo_root / "data/activities").glob("**/*.yaml")
    return yaml.safe_load(f.read_text(encoding="utf-8"))


def load_of(repo, *logs):
    save_app_sessions(repo, list(logs), UTC0)
    rebuild_app_activities(repo)
    a = stored(repo)
    assert a["calculated"]["base_effort_au"] == base(7)
    return a["calculated"]["systemic_multiplier"], a["calculated"]["lower_body_multiplier"]


def items(*done, **kw):
    return {"duration_seconds": 3600, "items": [{"segment_type": t, "station": None, "done": True, **kw} for t in done]}


def test_watch_minutes_weight_the_session_and_rest_does_not_count(repo):
    steps = [step("run", 900), step("rox", 60), step("stn", 2700), step("rest", 500)]
    assert load_of(repo, hyrox_log({"steps": steps})) == pytest.approx((0.75 + 0.25 * 0.25, 0.70 + 0.30 * 0.25))


def test_only_stations_or_only_running(repo):
    assert load_of(repo, hyrox_log({"steps": [step("stn", 900)]})) == (0.75, 0.70)
    assert load_of(repo, hyrox_log({"steps": [step("run", 900)]})) == (1.0, 1.0)


def test_phone_times_count_when_every_run_and_station_has_one(repo):
    p = items("run", "station")
    p["items"][0]["duration_seconds"], p["items"][1]["duration_seconds"] = 300, 900
    assert load_of(repo, hyrox_log(p, "app"))[0] == pytest.approx(0.75 + 0.25 * 0.25)


def planned_session(**kw):
    return {"id": "h_1", "date": "2030-01-09", "day_of_week": 2, "week_number": 1, "kind": "brick", "duration_minutes": 50, "target_rpe": 7,
            "rounds": 2, "segments": [{"segment_type": "run", "distance_m": 1000, "pace_s_per_km": 300},
                                      {"segment_type": "station", "station": "wall_balls", "reps": 50, "load_kg": 6, "rest_after_seconds": 60}],
            "warmup": [{"title": "Jog", "duration_seconds": 300}], "cooldown": [{"title": "Walk", "duration_seconds": 180}], **kw}


def test_without_times_the_planned_minutes_count(repo):
    plan(repo, hyrox=[planned_session()])
    # 10 min of running in 50 - 8 (warm-up, cool-down) - 2 (rest) = 40 min of work
    assert load_of(repo, hyrox_log(items("run", "station"), "app", planned="h_1"))[0] == pytest.approx(0.75 + 0.25 * 0.25)


def test_the_planned_minutes_stay_known_after_a_new_plan(repo):
    plan(repo, hyrox=[planned_session()])
    first = load_of(repo, hyrox_log(items("run", "station"), "app", planned="h_1"))
    plan(repo)
    assert load_of(repo, hyrox_log(items("run", "station"), "app", planned="h_1")) == first


def test_without_times_or_plan_it_is_half_and_half(repo):
    assert load_of(repo, hyrox_log(items("run", "station"), "app"))[0] == pytest.approx(0.875)


def test_a_run_that_was_skipped_does_not_count_as_planned(repo):
    plan(repo, hyrox=[planned_session()])
    assert load_of(repo, hyrox_log(items("station"), "app", planned="h_1")) == (0.75, 0.70)


def test_a_simulation_known_only_by_its_strava_name_is_half_and_half():
    assert compute_load(act("hyrox_sim", "HYROX simulation"), 8).systemic_multiplier == pytest.approx(0.875)


def test_the_planned_load_uses_the_same_minutes():
    est = px.estimate_session_load(HyroxSession(**planned_session()))
    b = base(7, 50)
    assert (est["systemic_au"], est["lower_body_au"]) == (round(b * 0.8125, 1), round(b * 0.775, 1))
    # a session with a time on every station: no guess from the length
    timed = planned_session(segments=[{"segment_type": "run", "distance_m": 1000, "pace_s_per_km": 300},
                                      {"segment_type": "station", "station": "ski_erg", "duration_seconds": 300}])
    assert px.estimate_session_load(HyroxSession(**timed))["systemic_au"] == round(b * 0.875, 1)


# ------------------------------------------------------------------ the history, once


def test_recompute_loads_corrects_the_history(repo):
    old = act(name="Push", sport="strength")
    old.calculated = compute_load(old, 8).model_copy(update={"base_effort_au": 85.0, "systemic_load_au": 46.8})
    repo.write_yaml("data/activities/2030-01/2030-01-09_strength_0700.yaml", old)
    save_app_sessions(repo, [hyrox_log({"steps": [step("run", 900), step("stn", 2700)]})], UTC0)

    assert recompute_loads(repo) == 1
    got = {p.name[11:19]: yaml.safe_load(p.read_text(encoding="utf-8"))["calculated"] for p in (repo.repo_root / "data/activities").glob("**/*.yaml")}
    assert got["strength"]["systemic_load_au"] == round(base(8) * 0.55, 1) and got["strength"]["estimated_rpe"] == 8
    assert got["hyroxsim"]["systemic_multiplier"] == pytest.approx(0.8125)
    assert recompute_loads(repo) == 0  # nothing left to correct


def test_recompute_loads_keeps_a_watch_session_on_its_strava_copy(repo):
    copy = act("strength", "Evening Workout", start_time=datetime(2030, 1, 9, 17, tzinfo=timezone.utc), created_at=datetime(2030, 1, 9, 17, tzinfo=timezone.utc))
    copy.calculated = compute_load(copy, 8).model_copy(update={"systemic_load_au": 1.0})
    repo.write_yaml("data/activities/2030-01/2030-01-09_strength_1700.yaml", copy)
    save_app_sessions(repo, [hyrox_log({"steps": [step("run", 900), step("stn", 2700)]})], UTC0)
    rebuild_app_activities(repo)
    recompute_loads(repo)
    a = stored(repo)
    assert a["sport_type"] == "hyrox_sim" and a["calculated"]["systemic_multiplier"] == pytest.approx(0.8125)
    assert a["app_session"]["calculated"]["systemic_load_au"] == round(base(8) * 0.55, 1)  # Strava's own value, corrected too
