import ast
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from resilio.dashboard import sync
from tests.unit.dashboard_helpers import athlete  # noqa: F401

DASHBOARD = Path(sync.__file__).parent


@pytest.fixture
def ok_sources(monkeypatch):
    monkeypatch.setattr(sync, "sync_strava", lambda: SimpleNamespace(rate_limited=False))
    monkeypatch.setattr(sync, "sync_lifting", lambda: SimpleNamespace())
    monkeypatch.setattr(sync, "is_lift_error", lambda r: False)
    monkeypatch.setattr(sync.wellness_sync, "sync_all", lambda: {"ok": True, "sources": {}, "warnings": []})


def _state(root):
    return json.loads((root / "data" / "state" / "dashboard_sync.json").read_text(encoding="utf-8"))


def test_all_sources_succeed(athlete, ok_sources):
    result = sync.run_sync()
    assert result == {
        "Strava": {"ok": True, "error": None},
        "Hevy": {"ok": True, "error": None},
        "Intervals.icu": {"ok": True, "error": None},
    }
    assert _state(athlete)["results"] == result
    assert not sync.lock_path().exists()


def test_one_failure_does_not_stop_others(athlete, ok_sources, monkeypatch):
    def fail():
        return {"ok": False, "error_type": "refused", "message": "run `resilio wellness push-history` first."}

    monkeypatch.setattr(sync.wellness_sync, "sync_all", fail)
    called = []
    monkeypatch.setattr(sync, "sync_lifting", lambda: called.append("hevy") or SimpleNamespace())
    result = sync.run_sync()
    assert called == ["hevy"]
    assert result["Intervals.icu"] == {"ok": False, "error": "run `resilio wellness push-history` first."}
    assert result["Strava"]["ok"] is True


def test_missing_app_link_is_not_a_failure(athlete, ok_sources, monkeypatch):
    def not_configured():
        return {"ok": False, "error_type": "config", "message": "Missing hyrox_app.service_role_key", "sources": {}, "warnings": []}

    monkeypatch.setattr(sync.wellness_sync, "sync_all", not_configured)
    assert sync.run_sync()["Intervals.icu"] == {"ok": True, "error": None}


def test_strava_rate_limit_reported(athlete, ok_sources, monkeypatch):
    monkeypatch.setattr(sync, "sync_strava", lambda: SimpleNamespace(rate_limited=True))
    assert sync.run_sync()["Strava"] == {"ok": False, "error": "Rate limited. Try again in 15 minutes."}


def test_unexpected_exception_message_is_not_exposed(athlete, ok_sources, monkeypatch):
    def boom():
        raise RuntimeError("token=abc123")

    monkeypatch.setattr(sync, "sync_lifting", boom)
    assert sync.run_sync()["Hevy"] == {"ok": False, "error": "Last sync failed"}


def test_overlap_raises(athlete, ok_sources):
    path = sync.lock_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("x", encoding="utf-8")
    with pytest.raises(sync.SyncRunning):
        sync.run_sync()


def test_stale_lock_is_replaced(athlete, ok_sources):
    import os
    import time

    path = sync.lock_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("x", encoding="utf-8")
    old = time.time() - 3600
    os.utime(path, (old, old))
    assert sync.run_sync()["Strava"]["ok"] is True


FORBIDDEN = {"push_lifting_week", "create_routine", "update_routine", "create_routine_folder", "push", "push_week"}


def test_dashboard_package_has_no_hevy_write_path():
    for path in DASHBOARD.glob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        names = {n.name for n in ast.walk(tree) if isinstance(n, ast.alias)}
        names |= {n.attr for n in ast.walk(tree) if isinstance(n, ast.Attribute)}
        names |= {n.id for n in ast.walk(tree) if isinstance(n, ast.Name)}
        modules = {n.module for n in ast.walk(tree) if isinstance(n, ast.ImportFrom)}
        assert not names & FORBIDDEN, f"{path.name}: {names & FORBIDDEN}"
        assert "resilio.core.lifting.push" not in modules, path.name


def test_failed_strava_report_is_a_failure(athlete, ok_sources, monkeypatch):
    from resilio.schemas.sync import SyncPhase, SyncReport

    monkeypatch.setattr(sync, "sync_strava", lambda: SyncReport(phase=SyncPhase.FAILED))
    assert sync.run_sync()["Strava"] == {"ok": False, "error": "Last sync failed"}


def test_strava_activity_failures_are_a_failure(athlete, ok_sources, monkeypatch):
    from resilio.schemas.sync import SyncReport

    monkeypatch.setattr(sync, "sync_strava", lambda: SyncReport(activities_failed=2))
    assert sync.run_sync()["Strava"]["ok"] is False
