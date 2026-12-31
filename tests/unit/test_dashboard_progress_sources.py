from datetime import date
from types import SimpleNamespace

import pytest

from resilio.dashboard import read_model
from tests.unit.dashboard_helpers import athlete, TODAY  # noqa: F401

GROUPS = [
    SimpleNamespace(group="chest", hard_sets=6.0, mev=8, mav=14),
    SimpleNamespace(group="quads", hard_sets=0.0, mev=8, mav=14),
]


@pytest.fixture
def volume(monkeypatch):
    seen = {}

    def fake(week_start=None, hybrid=True):
        seen["week"] = week_start
        return SimpleNamespace(groups=GROUPS)

    monkeypatch.setattr(read_model, "get_lift_volume", fake)
    return seen


def test_progress_rings_order_and_wait_state(athlete, volume):
    rings = read_model.progress_page(TODAY)["rings"]
    assert [r["name"] for r in rings] == ["Readiness", "Load ratio", "Sleep", "HRV", "Resting HR", "VO2max"]
    assert rings[0] == {"name": "Readiness", "raw": "Objective data only", "score": 60, "color": "yellow"}
    assert rings[1]["raw"] == "0.90"
    assert rings[2]["raw"] == "Waiting for data"


def test_progress_load_and_running(athlete, volume):
    data = read_model.progress_page(TODAY)
    assert data["load"][-1] == {"date": "2030-01-16", "fitness": 10.0, "fatigue": 8.0}
    assert len(data["running"]) == 13
    assert data["running"][-1]["start"] == "2030-01-14"
    week1 = next(w for w in data["running"] if w["start"] == "2030-01-07")
    assert week1["km"] == 4.2


def test_progress_strength_and_sets(athlete, volume):
    data = read_model.progress_page(TODAY)
    assert data["strength"] == [{
        "name": "Incline Bench Press (Dumbbell)", "values": [40.0], "best": 40, "latest": 40,
    }]
    assert volume["week"] == "2030-01-07"
    assert data["hard_sets"]["week_start"] == "2030-01-07"
    assert data["hard_sets"]["groups"][0] == {"group": "Chest", "sets": 6, "mev": 8, "mav": 14}


def test_sources_connections(athlete, monkeypatch):
    from resilio.core import wellness_store
    wellness_store.write_state({"sources": {"polar": {"last_success_at": "2030-01-10T08:00:00+00:00"}}})
    monkeypatch.setattr(read_model, "google_calendar_enabled", lambda: True)
    data = read_model.sources_page(TODAY, google_production=False)
    rows = {c["source"]: c for c in data["connections"]}
    assert rows["Strava"]["status"] == "Connected"
    assert rows["Strava"]["records"] == 3
    assert rows["Hevy"]["note"] == "Read only"
    assert rows["Intervals.icu"]["status"] == "Connected"
    assert rows["Intervals.icu"]["note"] == "Cloud copy"
    assert rows["Google Calendar"]["note"] == "App in Testing mode"
    assert "super-secret-value" not in str(data)


def test_sources_leave_google_out_when_it_is_off(athlete, monkeypatch):
    monkeypatch.setattr(read_model, "google_calendar_enabled", lambda: False)
    assert "Google Calendar" not in {c["source"] for c in read_model.sources_page(TODAY, False)["connections"]}


def test_sources_intervals_not_connected(athlete, monkeypatch):
    rows = {c["source"]: c for c in read_model.sources_page(TODAY, False)["connections"]}
    assert rows["Intervals.icu"]["status"] == "Not connected"
    assert rows["Intervals.icu"]["note"] == "Not synced yet"


def test_sources_reports_stale_wellness_and_failures(athlete, monkeypatch):
    wellness = athlete / "data" / "wellness" / "2030-01.yaml"
    wellness.parent.mkdir(parents=True)
    wellness.write_text(
        "days:\n  '2030-01-01': {sleepScore: 70, hrv: 60}\n  '2030-01-15': {restingHR: 58}\n",
        encoding="utf-8",
    )
    state = athlete / "data" / "state" / "dashboard_sync.json"
    state.parent.mkdir(parents=True)
    state.write_text('{"results": {"Strava": {"ok": false, "error": "Rate limited. Try again in 15 minutes."}}}', encoding="utf-8")
    monkeypatch.setattr(read_model, "google_calendar_enabled", lambda: True)
    data = read_model.sources_page(TODAY, google_production=True)
    rows = {c["source"]: c for c in data["connections"]}
    assert "Sleep and HRV stopped on 1 Jan" in rows["Intervals.icu"]["provides_note"]
    assert rows["Strava"]["status"] == "Rate limited. Try again in 15 minutes."
    assert rows["Google Calendar"]["note"] == ""


def test_sources_lists_malformed_files_and_calculations(athlete):
    (athlete / "data" / "metrics" / "daily" / "bad.yaml").write_text("a: [", encoding="utf-8")
    data = read_model.sources_page(TODAY, False)
    assert data["malformed"] == ["data/metrics/daily/bad.yaml"]
    names = [c["number"] for c in data["calculations"]]
    assert names[:3] == ["Training base", "Fatigue", "Form"]
    assert "VO2max" in names


def test_load_chart_skips_incomplete_rows(athlete, volume):
    bad = athlete / "data" / "metrics" / "daily" / "2030-01-12.yaml"
    bad.write_text("date: '2030-01-12'\nctl_atl: null\n", encoding="utf-8")
    dates = [r["date"] for r in read_model.progress_page(TODAY)["load"]]
    assert dates == ["2030-01-09", "2030-01-16"]


def test_sources_survives_bad_sync_time(athlete):
    path = athlete / "data" / "athlete" / "training_history.yaml"
    path.write_text("last_strava_sync_at: not-a-date\n", encoding="utf-8")
    rows = {c["source"]: c for c in read_model.sources_page(TODAY, False)["connections"]}
    assert rows["Strava"]["last_sync"] is None
    assert rows["Hevy"]["status"] == "Connected"


def test_strength_follows_the_current_program(athlete, volume):
    workout = athlete / "data" / "lifting" / "workouts" / "2030-01" / "w2.yaml"
    workout.write_text(
        "id: w2\ntitle: Test\nstart_time: '2030-01-09T17:00:00Z'\nexercises:\n"
        "- {index: 0, title: Forearm Curl, exercise_template_id: A4, sets: [{index: 0, type: normal, weight_kg: 20.0, reps: 10}]}\n"
        "- {index: 1, title: Dropped Lift, exercise_template_id: A9, sets: [{index: 0, type: normal, weight_kg: 50.0, reps: 5}]}\n",
        encoding="utf-8",
    )
    names = [l["name"] for l in read_model.progress_page(TODAY)["strength"]]
    assert names == ["Incline Bench Press (Dumbbell)", "Forearm Curl"]


def test_sources_intervals_last_sync_uses_its_own_success(athlete, monkeypatch):
    from datetime import datetime, timezone
    from resilio.core import wellness_store
    wellness_store.record_sync("intervals", ok=True, now=datetime(2030, 1, 10, 8, 0, tzinfo=timezone.utc))
    wellness_store.record_sync("polar", ok=True, now=datetime(2030, 1, 12, 8, 0, tzinfo=timezone.utc))
    rows = {c["source"]: c for c in read_model.sources_page(TODAY, False)["connections"]}
    assert rows["Intervals.icu"]["last_sync"] == read_model._short_time("2030-01-10T08:00:00+00:00")
