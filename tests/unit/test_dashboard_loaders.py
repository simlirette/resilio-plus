from datetime import date

import pytest

from resilio.dashboard import loaders
from tests.unit.dashboard_helpers import athlete, TODAY  # noqa: F401


def test_loads_plan_profile_and_activities(athlete):
    assert loaders.load_plan()["total_weeks"] == 3
    assert loaders.load_profile()["goal"]["type"] == "10k"
    days = [a["date"] for a in loaders.load_activities()]
    assert days == sorted(days)
    assert days[0] == "2030-01-07"


def test_missing_plan_returns_none(athlete):
    (athlete / "data" / "plans" / "current_plan.yaml").unlink()
    assert loaders.load_plan() is None


def test_malformed_file_raises_with_relative_path(athlete):
    bad = athlete / "data" / "athlete" / "profile.yaml"
    bad.write_text("a: [", encoding="utf-8")
    with pytest.raises(loaders.DataFileError) as err:
        loaders.load_profile()
    assert err.value.path == "data/athlete/profile.yaml"


def test_daily_metrics_sorted_and_windowed(athlete):
    rows = loaders.load_daily_metrics(since=date(2030, 1, 10))
    assert [r["date"] for r in rows] == ["2030-01-16"]


def test_scan_reports_malformed_files(athlete):
    assert loaders.scan_malformed() == []
    (athlete / "data" / "metrics" / "daily" / "bad.yaml").write_text("a: [", encoding="utf-8")
    assert loaders.scan_malformed() == ["data/metrics/daily/bad.yaml"]


def test_wellness_series_empty_then_read(athlete):
    assert loaders.load_wellness_series("hrv") == []
    target = athlete / "data" / "wellness" / "2030-01.yaml"
    target.parent.mkdir(parents=True)
    target.write_text(
        "days:\n  '2030-01-15': {hrv: 60.0}\n  '2030-01-14': {hrv: 55.0, restingHR: 58}\n",
        encoding="utf-8",
    )
    assert loaders.load_wellness_series("hrv") == [
        (date(2030, 1, 14), 55.0),
        (date(2030, 1, 15), 60.0),
    ]
