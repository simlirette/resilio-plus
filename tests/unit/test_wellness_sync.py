import pytest
import yaml
from typer.testing import CliRunner

from resilio.cli import app
from resilio.core import wellness_cloud, wellness_sync
from resilio.core.applink.client import AppLinkError


@pytest.fixture
def root(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    return tmp_path


def test_sync_ok_envelope(root, monkeypatch):
    monkeypatch.setattr(wellness_sync, "connect", lambda: ("db", "ath-1"))
    monkeypatch.setattr(wellness_cloud, "mirror", lambda db, aid, now=None: {"ok": True, "sources": {}, "resolved_days": 3, "warnings": []})
    result = CliRunner().invoke(app, ["wellness", "sync"])
    assert result.exit_code == 0 and '"resolved_days": 3' in result.stdout


def test_sync_not_configured(root, monkeypatch):
    def boom():
        raise AppLinkError("config", "Missing hyrox_app.service_role_key in config/secrets.local.yaml")
    monkeypatch.setattr(wellness_sync, "connect", boom)
    report = wellness_sync.sync_all()
    assert report["ok"] is False and report["error_type"] == "config"
    result = CliRunner().invoke(app, ["wellness", "sync"])
    assert result.exit_code != 0 and '"error_type": "config"' in result.stdout


def test_sync_refused_is_reported(root, monkeypatch):
    monkeypatch.setattr(wellness_sync, "connect", lambda: ("db", "ath-1"))

    def refuse(db, aid, now=None):
        raise wellness_cloud.MirrorRefused("run `resilio wellness push-history` first.")
    monkeypatch.setattr(wellness_cloud, "mirror", refuse)
    report = wellness_sync.sync_all()
    assert report == {"ok": False, "error_type": "refused", "message": "run `resilio wellness push-history` first.",
                      "sources": {}, "warnings": []}


def test_push_history_uploads_then_rebuilds(root, monkeypatch):
    calls = []
    monkeypatch.setattr(wellness_sync, "connect", lambda: ("db", "ath-1"))
    monkeypatch.setattr(wellness_sync, "load_app_config", lambda: "cfg")
    monkeypatch.setattr(wellness_cloud, "upload_history", lambda db, aid: calls.append(("upload", aid)) or {"rows": 7, "skipped": 2})
    monkeypatch.setattr(wellness_cloud, "call_function", lambda cfg, body: calls.append(("fn", body)) or {"resolved_days": 5})
    result = CliRunner().invoke(app, ["wellness", "push-history"])
    assert result.exit_code == 0
    assert calls == [("upload", "ath-1"), ("fn", {"rebuild": "all", "athlete_id": "ath-1"})]
    assert '"raw_rows": 7' in result.stdout and '"skipped": 2' in result.stdout and '"resolved_days": 5' in result.stdout


def test_sync_config_parse_error_never_leaks(root, monkeypatch):
    def boom():
        raise yaml.YAMLError("SUPERSECRET")
    monkeypatch.setattr(wellness_sync, "connect", boom)
    report = wellness_sync.sync_all()
    assert report["ok"] is False and report["error_type"] == "config"
    assert "SUPERSECRET" not in str(report) and "could not be read" in report["message"]
