from pathlib import Path

from typer.testing import CliRunner

from resilio.cli import app
from resilio.cli.commands import dashboard as command


def test_missing_build_stops_with_command(monkeypatch, tmp_path):
    monkeypatch.setattr(command, "STATIC_DIR", tmp_path / "missing")
    result = CliRunner().invoke(app, ["dashboard", "serve"])
    assert result.exit_code != 0
    assert "pnpm --filter @resilio/dashboard build" in result.stdout


def test_serve_binds_loopback_only(monkeypatch, tmp_path):
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("x", encoding="utf-8")
    monkeypatch.setattr(command, "STATIC_DIR", static)
    seen = {}
    monkeypatch.setattr(command.uvicorn, "run", lambda app, host, port, **kw: seen.update(host=host, port=port))
    result = CliRunner().invoke(app, ["dashboard", "serve", "--port", "8421"])
    assert result.exit_code == 0
    assert seen == {"host": "127.0.0.1", "port": 8421}
    assert "http://127.0.0.1:8421" in result.stdout


def test_tailscale_host_requires_login(monkeypatch, tmp_path):
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("x", encoding="utf-8")
    monkeypatch.setattr(command, "STATIC_DIR", static)
    result = CliRunner().invoke(app, ["dashboard", "serve", "--tailscale-host", "pc.example.ts.net"])
    assert result.exit_code != 0
    assert "--tailscale-login" in result.stdout
