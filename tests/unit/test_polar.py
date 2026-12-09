from datetime import datetime, timezone

import pytest
import yaml
from typer.testing import CliRunner

from resilio.cli import app
from resilio.core import polar

SECRET = "polar-client-secret-value"
TOKEN = "polar-access-token-value"


class FakeResponse:
    def __init__(self, status, payload=None):
        self.status_code = status
        self._payload = payload

    def json(self):
        if isinstance(self._payload, Exception):
            raise self._payload
        return self._payload


class FakeDB:
    def __init__(self):
        self.rows = {}

    def upsert(self, table, rows, on_conflict):
        assert table == "polar_tokens" and on_conflict == "athlete_id"
        for r in rows:
            self.rows[r["athlete_id"]] = dict(r)
        return len(rows)

    def select(self, table, params):
        aid = params["athlete_id"].removeprefix("eq.")
        cols = params["select"].split(",")
        r = self.rows.get(aid)
        return [{c: r.get(c) for c in cols}] if r else []


@pytest.fixture
def root(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    (tmp_path / "config").mkdir()
    (tmp_path / "config" / "secrets.local.yaml").write_text(
        yaml.safe_dump({"polar": {"client_id": "cid", "client_secret": SECRET}}), encoding="utf-8")
    monkeypatch.chdir(tmp_path)
    return tmp_path


@pytest.fixture
def store():
    return polar.SupabaseTokenStore(FakeDB(), "ath-1")


def _token_post(reg_status=200, body=None):
    def fake_post(url, timeout=None, **kwargs):
        if url == polar.TOKEN_URL:
            return FakeResponse(200, body if body is not None else {"access_token": TOKEN, "x_user_id": 42, "expires_in": 3600})
        return FakeResponse(reg_status, {})
    return fake_post


def test_authorization_url(root):
    url = polar.authorization_url()
    assert "client_id=cid" in url and "redirect_uri=http%3A%2F%2Flocalhost" in url and SECRET not in url


def test_exchange_registers_then_saves_to_supabase(root, monkeypatch, store):
    monkeypatch.setattr(polar.requests, "post", _token_post(409))
    out = polar.exchange_code("abc", store, now=datetime(2030, 1, 1, tzinfo=timezone.utc))
    assert out == {"user_id": "42", "registered": "existing", "expires_at": "2030-01-01T01:00:00+00:00"}
    row = store.db.rows["ath-1"]
    assert row["access_token"] == TOKEN and row["polar_user_id"] == "42"
    assert TOKEN not in str(out)
    assert not list((root / "config").glob("polar_token*"))


def test_registration_failure_saves_nothing(root, monkeypatch, store):
    monkeypatch.setattr(polar.requests, "post", _token_post(500))
    with pytest.raises(polar.PolarError) as err:
        polar.exchange_code("abc", store)
    assert "resilio polar auth url" in err.value.message
    assert store.db.rows == {}


def test_rejected_code_is_auth(root, monkeypatch, store):
    monkeypatch.setattr(polar.requests, "post", lambda url, timeout=None, **kw: FakeResponse(400, {}))
    with pytest.raises(polar.PolarError) as err:
        polar.exchange_code("bad", store)
    assert err.value.error_type == "auth"


def test_status_never_returns_token(root, monkeypatch, store):
    assert polar.token_status(store) == {"connected": False}
    monkeypatch.setattr(polar.requests, "post", _token_post(200))
    polar.exchange_code("abc", store, now=datetime(2030, 1, 1, tzinfo=timezone.utc))
    status = polar.token_status(store)
    assert status["connected"] is True and status["user_id"] == "42" and TOKEN not in str(status)


def test_move_legacy_token(root, store):
    legacy = root / "config" / "polar_token.local.yaml"
    legacy.write_text(yaml.safe_dump({"access_token": TOKEN, "user_id": "42", "obtained_at": "2026-12-07T18:30:17+00:00",
                                      "expires_in": 315359999}), encoding="utf-8")
    out = polar.move_legacy_token(store)
    assert out == {"moved": True, "user_id": "42"}
    assert store.db.rows["ath-1"]["access_token"] == TOKEN
    assert store.db.rows["ath-1"]["expires_at"].startswith("2036-12-0")
    assert not legacy.exists()


def test_move_without_legacy_file_is_config(root, store):
    with pytest.raises(polar.PolarError) as err:
        polar.move_legacy_token(store)
    assert err.value.error_type == "config"


def test_bad_secrets_yaml_does_not_echo(root):
    (root / "config" / "secrets.local.yaml").write_text("polar:\n  client_secret: SUPERSECRET: bad\n", encoding="utf-8")
    with pytest.raises(polar.PolarError) as err:
        polar.authorization_url()
    assert "SUPERSECRET" not in str(err.value)


def test_cli_status_uses_supabase(root, monkeypatch, store):
    monkeypatch.setattr("resilio.cli.commands.polar._store", lambda: store)
    result = CliRunner().invoke(app, ["polar", "auth", "status"])
    assert result.exit_code == 0 and '"connected": false' in result.stdout


def test_cli_exchange_error_has_no_secret(root, monkeypatch, store):
    monkeypatch.setattr("resilio.cli.commands.polar._store", lambda: store)
    monkeypatch.setattr(polar.requests, "post", lambda url, timeout=None, **kw: FakeResponse(400, {}))
    result = CliRunner().invoke(app, ["polar", "auth", "exchange", "--code", "x"])
    assert result.exit_code != 0 and '"error_type": "auth"' in result.stdout and SECRET not in result.stdout


def test_move_keeps_local_file_when_store_save_fails(root):
    legacy = root / "config" / "polar_token.local.yaml"
    legacy.write_text(yaml.safe_dump({"access_token": TOKEN, "user_id": "42", "obtained_at": "2026-12-07T18:30:17+00:00",
                                      "expires_in": 3600}), encoding="utf-8")

    class BrokenStore:
        def save(self, record):
            raise RuntimeError(f"db down {TOKEN}")

    with pytest.raises(polar.PolarError) as err:
        polar.move_legacy_token(BrokenStore())
    assert legacy.exists()
    assert TOKEN not in str(err.value)
