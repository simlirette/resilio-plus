"""Bug check 2026-12-30, group 1 (numbers): fitness without gaps, app-only sessions, honest sync,
return after a 0 km week, hard runs in the 80/20 check. Made-up athlete, no network."""

from datetime import date, datetime, timedelta, timezone

import pytest
import yaml
from typer.testing import CliRunner

from resilio.core import strava, workflows
from resilio.core.metrics import aggregate_daily_load, compute_daily_metrics
from resilio.core.repository import RepositoryIO
from resilio.schemas.activity import LoadCalculation, NormalizedActivity
from resilio.schemas.config import Config, Secrets, Settings, StravaSecrets
from resilio.schemas.metrics import DailyMetrics
from resilio.schemas.sync import SyncPhase, SyncReport

TODAY = date.today()


@pytest.fixture
def repo(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    return RepositoryIO()


def put(repo, day, load=60.0, sport="run", hhmm="0700", minutes=45, ident=None, name="Session", source="strava"):
    start = datetime(day.year, day.month, day.day, int(hhmm[:2]), int(hhmm[2:]), tzinfo=timezone.utc)
    a = NormalizedActivity(
        id=ident or f"strava_{day:%Y%m%d}{hhmm}", source=source, sport_type=sport, name=name, date=day,
        start_time=start, duration_minutes=minutes, duration_seconds=minutes * 60, created_at=start, updated_at=start,
        calculated=LoadCalculation(
            activity_id="x", duration_minutes=minutes, estimated_rpe=4, sport_type=sport, base_effort_au=load,
            systemic_multiplier=1, lower_body_multiplier=1, systemic_load_au=load, lower_body_load_au=load,
            session_type="easy"))
    repo.write_yaml(f"data/activities/{day:%Y-%m}/{day}_{sport}_{hhmm}.yaml", a)
    return a


def metrics(repo, day) -> DailyMetrics:
    m = repo.read_yaml(f"data/metrics/daily/{day}.yaml", DailyMetrics)
    assert isinstance(m, DailyMetrics), f"no metrics for {day}"
    return m


def config():
    return Config(settings=Settings(), loaded_at=datetime.now(timezone.utc), secrets=Secrets(strava=StravaSecrets(
        client_id="c", client_secret="s", access_token="t", refresh_token="r", token_expires_at=0)))


def fake_strava(monkeypatch, report=None):
    """A Strava with nothing new (or the given final report)."""
    def gen(*a, **k):
        return report or SyncReport()
        yield
    monkeypatch.setattr(workflows, "_fetch_and_update_athlete_profile", lambda *_: None)
    monkeypatch.setattr(workflows, "sync_strava_generator", gen)


# ------------------------------------------------------------------ bug 1: fitness after days without a sync


def test_a_gap_gives_the_same_numbers_as_daily_syncs(repo):
    start = TODAY - timedelta(days=40)
    for i in range(41):
        if i not in (37, 38, 39):
            put(repo, start + timedelta(days=i))
    for i in range(41):
        compute_daily_metrics(start + timedelta(days=i), repo)
    truth = metrics(repo, TODAY)

    for i in (37, 38, 39, 40):
        (repo.repo_root / f"data/metrics/daily/{start + timedelta(days=i)}.yaml").unlink()
    after_gap = compute_daily_metrics(TODAY, repo)

    assert after_gap.ctl_atl.ctl == truth.ctl_atl.ctl > 40
    assert after_gap.acwr is not None and after_gap.acwr.acwr == truth.acwr.acwr
    assert metrics(repo, TODAY - timedelta(days=2)).daily_load.systemic_load_au == 0


def test_sync_without_new_activities_fills_the_rest_days(repo, monkeypatch):
    start = TODAY - timedelta(days=20)
    for i in range(18):
        put(repo, start + timedelta(days=i))
        compute_daily_metrics(start + timedelta(days=i), repo)
    before = metrics(repo, start + timedelta(days=17)).ctl_atl.ctl
    fake_strava(monkeypatch)
    workflows.run_sync_workflow(repo, config())
    assert before * 0.9 < metrics(repo, TODAY).ctl_atl.ctl < before


def test_sync_heals_an_old_reset(repo, monkeypatch):
    start = TODAY - timedelta(days=30)
    for i in range(31):
        if i != 15:
            put(repo, start + timedelta(days=i))
        compute_daily_metrics(start + timedelta(days=i), repo)
    truth, truth_16 = (metrics(repo, d).ctl_atl.ctl for d in (TODAY, start + timedelta(days=16)))
    bad = repo.repo_root / f"data/metrics/daily/{start + timedelta(days=16)}.yaml"
    doc = yaml.safe_load(bad.read_text(encoding="utf-8"))
    doc["ctl_atl"]["ctl"], doc["ctl_initialization_method"] = 2.6, "estimated"
    bad.write_text(yaml.safe_dump(doc), encoding="utf-8")
    fake_strava(monkeypatch)
    workflows.run_sync_workflow(repo, config())
    assert metrics(repo, start + timedelta(days=16)).ctl_atl.ctl == truth_16
    assert metrics(repo, TODAY).ctl_atl.ctl == truth


# ------------------------------------------------------------------ bug 2: sessions only in the app


def log(day, ident="log_s_1", kind="strength", at="16:00", minutes=60, rpe=7, title="Push", **kw):
    """An app log. ``at`` is the athlete's local time (this computer's time zone)."""
    start = datetime.fromisoformat(f"{day}T{at}").astimezone(timezone.utc)
    base = {"id": ident, "planned_session_id": None, "date": str(day), "kind": kind, "title": title, "status": "done",
            "started_at": start.isoformat(), "ended_at": (start + timedelta(minutes=minutes)).isoformat(), "rpe": rpe,
            "notes": "No pain", "source": "app", "deleted": False, "payload": {"duration_seconds": minutes * 60}}
    return {**base, **kw}


def rebuild(repo, logs):
    from resilio.core.app_sessions import rebuild_app_activities, save_app_sessions
    save_app_sessions(repo, logs)
    return rebuild_app_activities(repo)


D = date(2026, 12, 1)


@pytest.mark.parametrize("kw", [
    {"kind": "strength"},
    {"kind": "hyrox", "payload": {"duration_seconds": 3600, "items": [
        {"segment_type": "run", "done": True}, {"segment_type": "station", "done": True}]}},
    {"kind": "run", "payload": {"duration_seconds": 3600, "distance_km": 9.5}},
])
def test_a_session_only_in_the_app_adds_load(repo, kw):
    res = rebuild(repo, [log(D, **kw)])
    day = aggregate_daily_load(D, repo)
    assert day.activity_count == 1 and day.systemic_load_au > 20
    assert res.earliest_changed == D and res.added == 1
    assert rebuild(repo, [log(D, **kw)]).earliest_changed is None  # nothing new: nothing to recompute


def test_the_effort_from_the_app_counts(repo):
    rebuild(repo, [log(D, rpe=8), log(D + timedelta(days=1), ident="log_s_2", rpe=4)])
    assert aggregate_daily_load(D, repo).systemic_load_au > aggregate_daily_load(D + timedelta(days=1), repo).systemic_load_au


@pytest.mark.parametrize("kw", [{"status": "missed"}, {"status": "in_progress"}, {"deleted": True}, {"source": "strava"},
                                {"status": "planned"}, {"payload": {}, "ended_at": None}])
def test_what_is_not_a_done_app_session_adds_nothing(repo, kw):
    rebuild(repo, [log(D, **kw)])
    assert aggregate_daily_load(D, repo).activity_count == 0


@pytest.mark.parametrize("sport,hhmm,minutes", [("strength", "1600", 60), ("strength", "1604", 55), ("hyrox_sim", "1558", 63)])
def test_a_session_in_strava_and_in_the_app_counts_once(repo, sport, hhmm, minutes):
    put(repo, D, load=40, sport=sport, hhmm=hhmm, minutes=minutes)
    res = rebuild(repo, [log(D)])
    day = aggregate_daily_load(D, repo)
    assert (day.activity_count, day.systemic_load_au, res.in_strava) == (1, 40, 1)


def test_two_sessions_on_one_day_both_count(repo):
    put(repo, D, sport="strength", hhmm="0900", minutes=45)
    rebuild(repo, [log(D)])
    assert aggregate_daily_load(D, repo).activity_count == 2


def test_a_short_run_inside_a_gym_session_takes_only_its_own_minutes(repo):
    put(repo, D, sport="run", hhmm="1645", minutes=15)
    rebuild(repo, [log(D)])
    day = aggregate_daily_load(D, repo)
    alone = aggregate_daily_load(D + timedelta(days=1), repo)
    rebuild(repo, [log(D), log(D + timedelta(days=1), ident="log_s_2", minutes=45)])
    alone = aggregate_daily_load(D + timedelta(days=1), repo)
    assert day.activity_count == 2
    assert day.systemic_load_au - 60 == pytest.approx(alone.systemic_load_au)


@pytest.mark.parametrize("km,minutes", [(9.8, 58), (9.5, 70)])
def test_a_typed_run_that_strava_also_has_counts_once(repo, km, minutes):
    a = put(repo, D, sport="run", hhmm="0700", minutes=minutes)
    a.distance_km = km
    repo.write_yaml(f"data/activities/{D:%Y-%m}/{D}_run_0700.yaml", a)
    # a typed run is stamped when it was typed, hours after the run
    rebuild(repo, [log(D, kind="run", at="21:00", payload={"duration_seconds": 3600, "distance_km": 9.5})])
    assert aggregate_daily_load(D, repo).activity_count == 1


def test_strava_arriving_later_replaces_the_app_session(repo):
    rebuild(repo, [log(D)])
    put(repo, D, load=33, sport="strength", hhmm="1601", minutes=59)
    from resilio.core.app_sessions import rebuild_app_activities
    res = rebuild_app_activities(repo)
    assert aggregate_daily_load(D, repo).systemic_load_au == 33 and res.removed == 1 and res.earliest_changed == D


def test_a_deleted_log_takes_its_load_away(repo):
    rebuild(repo, [log(D)])
    assert rebuild(repo, []).earliest_changed == D
    assert aggregate_daily_load(D, repo).activity_count == 0


def _hevy(repo, start, title="Upper", minutes=50):
    from resilio.core.lifting.store import LiftingStore
    from resilio.schemas.lifting import HevyWorkout
    s = datetime.fromisoformat(start)
    LiftingStore(repo.repo_root / "data" / "lifting").save_workout(HevyWorkout(
        id=f"hevy-{start[:10]}", title=title, start_time=s, end_time=s + timedelta(minutes=minutes)))


def test_an_old_hevy_session_counts_once_in_any_time_zone(repo):
    from resilio.core.app_sessions import rebuild_app_activities
    # Hevy keeps UTC, Strava the local clock (UTC-4 here): same second, same title = the same session
    _hevy(repo, "2026-07-08T22:10:20+00:00")
    put(repo, date(2026, 7, 8), load=30, sport="strength", hhmm="1810", minutes=50, name="Upper")
    f = repo.repo_root / "data/activities/2026-07/2026-07-08_strength_1810.yaml"
    f.write_text(f.read_text(encoding="utf-8").replace("18:10:00", "18:10:20"), encoding="utf-8")
    # only in Hevy, late evening: the day is the athlete's day, not the UTC day
    _hevy(repo, "2026-07-11T01:00:00+00:00")
    rebuild_app_activities(repo)
    assert aggregate_daily_load(date(2026, 7, 8), repo).activity_count == 1
    assert aggregate_daily_load(date(2026, 7, 10), repo).activity_count == 1
    assert aggregate_daily_load(date(2026, 7, 11), repo).activity_count == 0


def test_app_sessions_never_shorten_the_strava_window_or_hide_a_strava_activity(repo):
    from resilio.cli.commands.sync import _determine_sync_window
    put(repo, TODAY - timedelta(days=6))
    rebuild(repo, [log(TODAY)])
    assert _determine_sync_window(repo) == 7
    ids, by_date = workflows._load_existing_activity_index(repo, "data/activities", None)
    assert TODAY not in by_date and len(ids) == 1


def test_lift_sync_updates_the_load_and_the_fitness(repo, monkeypatch):
    from resilio.api import app as app_api
    for i in range(10):
        put(repo, TODAY - timedelta(days=9 - i), load=10)
        compute_daily_metrics(TODAY - timedelta(days=9 - i), repo)
    before = metrics(repo, TODAY).ctl_atl.ctl
    monkeypatch.setattr(app_api, "_connect", lambda: (None, "a"))
    monkeypatch.setattr(app_api, "fetch_app_session_logs", lambda db, a: [log(TODAY - timedelta(days=2))])
    monkeypatch.setattr(app_api, "fetch_zones", lambda db, a: None)
    res = app_api.sync_app_lifting()
    assert res.load_only_in_app == 1
    assert metrics(repo, TODAY).ctl_atl.ctl > before
    assert metrics(repo, TODAY - timedelta(days=2)).daily_load.activity_count == 2


def test_an_app_gym_session_is_not_a_done_hyrox_session(repo):
    from resilio.api.hyrox import _week_activities
    rebuild(repo, [log(D), log(D, ident="log_h_1", kind="hyrox", at="09:00")])
    assert [a["sport_type"] for a in _week_activities(D, D)] == ["hyrox_station"]


# ------------------------------------------------------------------ bug 3: sync says OK when it failed


@pytest.mark.parametrize("exc,error_type,code", [
    (strava.StravaAuthError("token expired"), "auth", 3),
    (ConnectionError("no network"), "network", 4),
    (strava.StravaRateLimitError("slow down"), "rate_limit", 4),
])
def test_sync_that_fetched_nothing_is_an_error(repo, monkeypatch, exc, error_type, code):
    from resilio.api import sync as sync_api
    from resilio.cli import app
    import json

    def boom(*a, **k):
        raise exc
    monkeypatch.setattr(sync_api, "load_config", lambda *_: config())
    monkeypatch.setattr(workflows, "_fetch_and_update_athlete_profile", lambda *_: None)
    monkeypatch.setattr(strava, "fetch_activities", boom)
    out = CliRunner().invoke(app, ["sync", "--since", "7d"])
    envelope = json.loads(out.stdout[out.stdout.index("{"):])
    assert (out.exit_code, envelope["ok"], envelope["error_type"]) == (code, False, error_type)
    history = repo.repo_root / "data/athlete/training_history.yaml"
    doc = yaml.safe_load(history.read_text(encoding="utf-8")) if history.exists() else {}
    assert not doc.get("last_strava_sync_at")  # a failed sync never looks fresh


def test_an_activity_that_failed_is_reported_and_tried_again(repo, monkeypatch):
    from resilio.core.sync_state import read_resume_state
    fake_strava(monkeypatch, SyncReport(phase=SyncPhase.FAILED, activities_failed=1, errors=["Activity 7: timeout"]))
    res = workflows.run_sync_workflow(repo, config(), since=datetime(2026, 12, 1, tzinfo=timezone.utc))
    assert res.failure == "partial" and res.phase == SyncPhase.FAILED
    state = read_resume_state(repo)
    assert state.backfill_in_progress and state.target_start_date == date(2026, 12, 1)
    assert state.resume_before_timestamp is None


def test_a_failed_sync_does_not_write_unknown_days_as_rest(repo, monkeypatch):
    day = TODAY - timedelta(days=5)
    put(repo, day)
    compute_daily_metrics(day, repo)
    fake_strava(monkeypatch, SyncReport(phase=SyncPhase.FAILED, errors=["Page 1"], failure="network"))
    workflows.run_sync_workflow(repo, config())
    assert not (repo.repo_root / f"data/metrics/daily/{TODAY}.yaml").exists()


# ------------------------------------------------------------------ bug 9: after a week with 0 km


@pytest.mark.parametrize("prev2,recovery,low,high", [(30, False, 8, 15), (None, False, 5, 8), (0, False, 5, 8), (30, True, 8, 15)])
def test_after_a_zero_week_the_target_is_reduced(prev2, recovery, low, high):
    from resilio.core.guardrails.volume import suggest_weekly_target
    r = suggest_weekly_target(actual_prev_km=0, macro_prev_km=30, macro_next_km=33, run_days=4,
                              actual_prev2_km=prev2, is_recovery_transition=recovery)
    assert low <= r.suggested_target_km <= high < 33
    assert r.suggested_target_km <= r.hard_ceiling_km < 33
    assert r.adjustment_type.value == "RETURN_FROM_BREAK" and "0 km" in r.reasoning


def test_the_return_target_is_never_above_the_plan():
    from resilio.core.guardrails.volume import suggest_weekly_target
    r = suggest_weekly_target(actual_prev_km=0, macro_prev_km=5, macro_next_km=4, run_days=4)
    assert r.suggested_target_km == 4


# ------------------------------------------------------------------ bug 10: hard runs


def _runs(*types):
    return [{"date": "2026-12-01", "duration_minutes": 40, "calculated": {"session_type": t}} for t in types]


def test_hard_runs_are_not_easy():
    from resilio.api.analysis import api_validate_intensity_distribution
    r = api_validate_intensity_distribution(_runs("quality", "race", "quality", "race"))
    assert r.distribution["low_intensity_pct"] == 0 and r.distribution["high_intensity_pct"] == 100
    assert not any("Add" in x for x in r.recommendations)


def test_an_unknown_session_type_is_an_error_not_easy():
    from resilio.api.analysis import AnalysisError, api_validate_intensity_distribution
    assert isinstance(api_validate_intensity_distribution(_runs("easy", "easy", "mystery")), AnalysisError)


def test_a_typed_run_that_strava_has_in_two_parts_counts_once(repo):
    put(repo, D, load=15, hhmm="1000", minutes=15)
    put(repo, D, load=35, hhmm="1020", minutes=30)
    rebuild(repo, [log(D, kind="run", payload={"duration_seconds": 46 * 60, "distance_km": 8.0})])
    assert aggregate_daily_load(D, repo).systemic_load_au == 50


def test_a_typed_run_next_to_another_strava_run_still_counts(repo):
    put(repo, D, hhmm="0700", minutes=20)
    rebuild(repo, [log(D, kind="run", payload={"duration_seconds": 3600, "distance_km": 9.5})])
    assert aggregate_daily_load(D, repo).activity_count == 2
