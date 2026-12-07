import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

from resilio.core import polar, polar_wellness, wellness_store

FIX = Path(__file__).resolve().parents[1] / "fixtures" / "polar"
NOW = datetime(2030, 1, 4, tzinfo=timezone.utc)


def _fixture(name):
    return json.loads((FIX / f"{name}.json").read_text(encoding="utf-8"))


@pytest.fixture
def root(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    return tmp_path


def test_normalize_nights_sums_stages_and_keeps_missing_missing():
    days = polar_wellness.normalize_nights(_fixture("sleep")["nights"], "t")
    first = days["2030-01-02"]["sleep"]
    assert first["values"] == {"lightSecs": 15000, "deepSecs": 5000, "remSecs": 5400, "sleepScore": 79,
                               "interruptionSecs": 1200, "sleepSecs": 25400}
    assert first["device"] == "SYNTH-1" and first["fetched_at"] == "t"
    second = days["2030-01-03"]["sleep"]["values"]
    assert "sleepSecs" not in second and "deepSecs" not in second


def test_normalize_recharges_maps_fields():
    days = polar_wellness.normalize_recharges(_fixture("nightly_recharge")["recharges"], "t")
    assert days["2030-01-02"]["nightly_recharge"]["values"] == {
        "hrv": 63, "avgSleepingHR": 58, "breathingRate": 14.2, "ansCharge": 3.1, "rechargeStatus": 4}


def test_day_key_is_wake_date_in_fixtures():
    for night in _fixture("sleep")["nights"]:
        assert polar_wellness.day_key(night) == night["sleep_end_time"][:10]


def test_bad_date_is_skipped():
    assert polar_wellness.normalize_recharges([{"date": "nope", "heart_rate_avg": 58}], "t") == {}


def test_sync_polar_writes_raw_store(root, monkeypatch):
    payloads = {"/users/sleep": _fixture("sleep"), "/users/nightly-recharge": _fixture("nightly_recharge"),
                "/users/activities": _fixture("activities")}
    monkeypatch.setattr(polar, "get", lambda path, params=None: payloads[path])
    report = polar_wellness.sync_polar(now=NOW)
    assert report == {"days": 2, "oldest": "2030-01-02", "newest": "2030-01-03"}
    day = wellness_store.read_source("polar")["2030-01-02"]
    assert set(day) == {"sleep", "nightly_recharge", "activity"}
    assert day["sleep"]["fetched_at"] == NOW.isoformat()


def test_sync_polar_empty_is_fine(root, monkeypatch):
    monkeypatch.setattr(polar, "get", lambda path, params=None: None)
    assert polar_wellness.sync_polar(now=NOW) == {"days": 0, "oldest": None, "newest": None}


def test_unexpected_shape_is_schema_error(root, monkeypatch):
    monkeypatch.setattr(polar, "get", lambda path, params=None: {"nights": "busy"})
    with pytest.raises(polar.PolarError) as err:
        polar_wellness.sync_polar(now=NOW)
    assert err.value.error_type == "schema"
    assert not (root / "data/wellness/sources/polar").exists()


def test_normalize_activities_keys_by_start_date_and_maps_steps():
    days = polar_wellness.normalize_activities(_fixture("activities"), "t")
    assert days["2030-01-02"]["activity"]["values"] == {"steps": 9100, "activeKcal": 610}
    assert days["2030-01-03"]["activity"]["values"] == {"steps": 0, "activeKcal": 120}  # 0 is kept raw; resolver rejects it
    assert set(days) == {"2030-01-02", "2030-01-03"}


def test_activities_endpoint_returns_a_bare_list(root, monkeypatch):
    payloads = {"/users/sleep": None, "/users/nightly-recharge": None, "/users/activities": _fixture("activities")}
    monkeypatch.setattr(polar, "get", lambda path, params=None: payloads[path])
    assert polar_wellness.sync_polar(now=NOW)["days"] == 2


def test_activities_wrong_shape_is_schema_error(root, monkeypatch):
    payloads = {"/users/sleep": None, "/users/nightly-recharge": None, "/users/activities": {"oops": 1}}
    monkeypatch.setattr(polar, "get", lambda path, params=None: payloads[path])
    with pytest.raises(polar.PolarError) as err:
        polar_wellness.sync_polar(now=NOW)
    assert err.value.error_type == "schema"
