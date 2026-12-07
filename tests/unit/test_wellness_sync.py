# tests/unit/test_wellness_sync.py
from datetime import datetime, timedelta, timezone

import pytest
import yaml
from typer.testing import CliRunner

from resilio.cli import app
from resilio.core import intervals, polar, polar_wellness, wellness_store, wellness_sync

NOW = datetime(2030, 1, 10, tzinfo=timezone.utc)


@pytest.fixture
def root(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    return tmp_path


def _polar_ok(now=None):
    wellness_store.upsert_source("polar", {"2030-01-09": {"nightly_recharge": {"values": {"hrv": 60.0}}}})
    return {"days": 1, "oldest": "2030-01-09", "newest": "2030-01-09"}


def _intervals_ok(today=None, full=False):
    wellness_store.upsert_source("intervals", {"2030-01-09": {"wellness": {"values": {"hrv": 50.0, "restingHR": 55}}}})
    return {"days": 1, "oldest": "2029-12-26", "newest": "2030-01-09"}


def _polar_fail(now=None):
    raise polar.PolarError("config", "Add polar.client_id")


def _intervals_fail(today=None, full=False):
    raise intervals.IntervalsError("network", "Couldn't reach Intervals.icu.")


def test_both_sources_resolve_into_view(root, monkeypatch):
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_ok)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_ok)
    report = wellness_sync.sync_all(now=NOW)
    assert report["ok"] and report["resolved_days"] == 1 and report["warnings"] == []
    view = yaml.safe_load((root / "data/wellness/2030-01.yaml").read_text(encoding="utf-8"))
    assert view["days"]["2030-01-09"]["hrv"] == 60.0
    assert view["days"]["2030-01-09"]["_src"] == {"hrv": "polar", "restingHR": "intervals"}


def test_one_source_failing_still_ok(root, monkeypatch):
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_fail)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_ok)
    report = wellness_sync.sync_all(now=NOW)
    assert report["ok"] and report["sources"]["polar"] == {"ok": False, "error_type": "config", "message": "Add polar.client_id"}
    state = wellness_store.read_state()
    assert state["sources"]["polar"]["last_error"] == "config: Add polar.client_id"
    assert state["last_sync_at"] == NOW.isoformat()


def test_both_failing_is_not_ok_and_cli_exits_nonzero(root, monkeypatch):
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_fail)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_fail)
    assert wellness_sync.sync_all(now=NOW)["ok"] is False
    result = CliRunner().invoke(app, ["wellness", "sync"])
    assert result.exit_code != 0 and '"error_type": "network"' in result.stdout


def test_legacy_files_are_migrated_before_sync(root, monkeypatch):
    legacy = root / "data/wellness/2029-12.yaml"
    legacy.parent.mkdir(parents=True)
    legacy.write_text(yaml.safe_dump({"days": {"2029-12-01": {"hrv": 70.0}}}), encoding="utf-8")
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_fail)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_ok)
    wellness_sync.sync_all(now=NOW)
    view = yaml.safe_load(legacy.read_text(encoding="utf-8"))
    assert view["view"] == "resolved" and view["days"]["2029-12-01"]["hrv"] == 70.0
    assert "2029-12-01" in wellness_store.read_source("intervals")


def test_stale_polar_warning(root, monkeypatch):
    wellness_store.record_sync("polar", ok=True, now=NOW - timedelta(days=22))
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_fail)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_ok)
    warnings = wellness_sync.sync_all(now=NOW)["warnings"]
    assert len(warnings) == 1 and "22 days" in warnings[0]


def test_settings_override_priority(root, monkeypatch):
    (root / "config").mkdir()
    (root / "config/settings.yaml").write_text(
        yaml.safe_dump({"wellness": {"source_priority": {"hrv": ["intervals", "polar"]}}}), encoding="utf-8")
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_ok)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_ok)
    wellness_sync.sync_all(now=NOW)
    view = yaml.safe_load((root / "data/wellness/2030-01.yaml").read_text(encoding="utf-8"))
    assert view["days"]["2030-01-09"]["hrv"] == 50.0


def test_cli_rebuild(root):
    wellness_store.upsert_source("intervals", {"2030-01-09": {"wellness": {"values": {"hrv": 50.0}}}})
    result = CliRunner().invoke(app, ["wellness", "rebuild"])
    assert result.exit_code == 0 and '"resolved_days": 1' in result.stdout and '"warnings": []' in result.stdout


def test_invalid_priority_settings_warn_and_use_defaults(root, monkeypatch):
    (root / "config").mkdir()
    (root / "config/settings.yaml").write_text(
        yaml.safe_dump({"wellness": {"source_priority": {"hrv": ["bogus"]}}}), encoding="utf-8")
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_ok)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_ok)
    report = wellness_sync.sync_all(now=NOW)
    assert report["ok"]
    assert len(report["warnings"]) == 1
    assert report["warnings"][0].startswith("wellness.source_priority in config/settings.yaml is invalid:")
    assert report["warnings"][0].endswith("defaults used")
    view = yaml.safe_load((root / "data/wellness/2030-01.yaml").read_text(encoding="utf-8"))
    assert view["days"]["2030-01-09"]["hrv"] == 60.0
    days, warnings = wellness_sync.rebuild()
    assert days == 1 and len(warnings) == 1


def test_cli_rebuild_surfaces_priority_warning(root):
    (root / "config").mkdir()
    (root / "config/settings.yaml").write_text(
        yaml.safe_dump({"wellness": {"source_priority": {"hrv": ["bogus"]}}}), encoding="utf-8")
    wellness_store.upsert_source("intervals", {"2030-01-09": {"wellness": {"values": {"hrv": 50.0}}}})
    result = CliRunner().invoke(app, ["wellness", "rebuild"])
    assert result.exit_code == 0 and "defaults used" in result.stdout


def test_malformed_settings_yaml_uses_defaults_with_warning(root, monkeypatch):
    (root / "config").mkdir()
    (root / "config/settings.yaml").write_text("a: [", encoding="utf-8")
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_ok)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_ok)
    report = wellness_sync.sync_all(now=NOW)
    assert report["ok"] and report["resolved_days"] == 1
    assert report["warnings"] == ["config/settings.yaml is not valid YAML; default wellness priority used"]


def test_unexpected_source_exception_still_rebuilds(root, monkeypatch):
    legacy = root / "data/wellness/2029-12.yaml"
    legacy.parent.mkdir(parents=True)
    legacy.write_text(yaml.safe_dump({"days": {"2029-12-01": {"hrv": 70.0}}}), encoding="utf-8")

    def boom(today=None, full=False):
        raise RuntimeError("secret-token-123")

    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_ok)
    monkeypatch.setattr(intervals, "sync_wellness", boom)
    report = wellness_sync.sync_all(now=NOW)
    assert report["ok"] is True
    assert report["sources"]["intervals"] == {"ok": False, "error_type": "internal", "message": "RuntimeError"}
    assert "secret-token-123" not in str(wellness_store.read_state())
    view = yaml.safe_load(legacy.read_text(encoding="utf-8"))
    assert view["view"] == "resolved" and view["days"]["2029-12-01"]["hrv"] == 70.0


def test_unexpected_failures_everywhere_cli_gives_envelope(root, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("x")

    monkeypatch.setattr(polar_wellness, "sync_polar", boom)
    monkeypatch.setattr(intervals, "sync_wellness", boom)
    result = CliRunner().invoke(app, ["wellness", "sync"])
    assert result.exit_code != 0 and '"error_type": "internal"' in result.stdout


def test_cli_network_error_wins_over_polar_not_connected(root, monkeypatch):
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_fail)
    result = CliRunner().invoke(app, ["wellness", "sync"])
    assert result.exit_code != 0
    assert '"error_type": "network"' in result.stdout and "isn't connected" in result.stdout


def test_rebuild_failure_is_a_warning_not_a_crash(root, monkeypatch):
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_ok)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_ok)

    def boom(days):
        raise OSError("disk secret-path")

    monkeypatch.setattr(wellness_store, "write_resolved", boom)
    report = wellness_sync.sync_all(now=NOW)
    assert report["ok"] is True and report["resolved_days"] is None
    assert any("OSError" in w and "resilio wellness rebuild" in w for w in report["warnings"])
    assert "secret-path" not in str(report)
    result = CliRunner().invoke(app, ["wellness", "sync"])
    assert result.exit_code == 0 and "resolved_days" in result.stdout


def test_unreadable_settings_uses_defaults_with_warning(root, monkeypatch):
    (root / "config").mkdir()
    (root / "config/settings.yaml").write_bytes(b"\xff\xfe\x00bad: \x80")
    monkeypatch.setattr(polar_wellness, "sync_polar", _polar_ok)
    monkeypatch.setattr(intervals, "sync_wellness", _intervals_ok)
    report = wellness_sync.sync_all(now=NOW)
    assert report["ok"] and report["resolved_days"] == 1
    assert len(report["warnings"]) == 1 and "default wellness priority used" in report["warnings"][0]
