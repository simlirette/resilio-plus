from datetime import datetime, timezone

import pytest
import requests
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


@pytest.fixture
def root(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    (tmp_path / "config").mkdir()
    (tmp_path / "config" / "secrets.local.yaml").write_text(
        yaml.safe_dump({"polar": {"client_id": "cid", "client_secret": SECRET}}), encoding="utf-8"
    )
    monkeypatch.chdir(tmp_path)
    return tmp_path


def _write_token(root):
    (root / "config" / "polar_token.local.yaml").write_text(
        yaml.safe_dump({"access_token": TOKEN, "user_id": "42", "obtained_at": "2030-01-01T00:00:00+00:00", "expires_in": None}),
        encoding="utf-8",
    )


def test_authorization_url_has_client_and_redirect(root):
    url = polar.authorization_url()
    assert url.startswith("https://flow.polar.com/oauth2/authorization?")
    assert "client_id=cid" in url and "redirect_uri=http%3A%2F%2Flocalhost" in url
    assert SECRET not in url


def test_missing_credentials_is_config_error(root):
    (root / "config" / "secrets.local.yaml").write_text("strava: {}\n", encoding="utf-8")
    with pytest.raises(polar.PolarError) as err:
        polar.authorization_url()
    assert err.value.error_type == "config"


def test_exchange_saves_token_and_registers(root, monkeypatch):
    calls = []

    def fake_post(url, timeout=None, **kwargs):
        calls.append((url, kwargs))
        if url == polar.TOKEN_URL:
            return FakeResponse(200, {"access_token": TOKEN, "x_user_id": 42, "expires_in": 315360000})
        return FakeResponse(409, {})

    monkeypatch.setattr(polar.requests, "post", fake_post)
    result = polar.exchange_code("abc", now=datetime(2030, 1, 1, tzinfo=timezone.utc))
    assert result == {"user_id": "42", "registered": "existing", "expires_in": 315360000}
    assert calls[0][1]["auth"] == ("cid", SECRET)
    assert calls[0][1]["data"]["code"] == "abc"
    assert calls[1][0] == f"{polar.API_URL}/users"
    assert calls[1][1]["json"] == {"member-id": polar.MEMBER_ID}
    saved = yaml.safe_load((root / "config" / "polar_token.local.yaml").read_text(encoding="utf-8"))
    assert saved["access_token"] == TOKEN and saved["user_id"] == "42"
    assert TOKEN not in str(result)


def test_exchange_rejected_code_is_auth_error(root, monkeypatch):
    monkeypatch.setattr(polar.requests, "post", lambda url, timeout=None, **kw: FakeResponse(400, {}))
    with pytest.raises(polar.PolarError) as err:
        polar.exchange_code("bad")
    assert err.value.error_type == "auth"
    assert not (root / "config" / "polar_token.local.yaml").exists()


@pytest.mark.parametrize("status,error_type", [(401, "auth"), (403, "auth"), (429, "rate_limit"), (500, "network")])
def test_get_errors_are_typed_and_secret_free(root, monkeypatch, status, error_type):
    _write_token(root)
    monkeypatch.setattr(polar.requests, "get", lambda url, **kw: FakeResponse(status, {}))
    with pytest.raises(polar.PolarError) as err:
        polar.get("/users/sleep")
    assert err.value.error_type == error_type
    assert TOKEN not in str(err.value) and SECRET not in str(err.value)


@pytest.mark.parametrize("status", [204, 404])
def test_get_no_data_returns_none(root, monkeypatch, status):
    _write_token(root)
    monkeypatch.setattr(polar.requests, "get", lambda url, **kw: FakeResponse(status, None))
    assert polar.get("/users/sleep") is None


def test_get_sends_bearer_and_parses_json(root, monkeypatch):
    _write_token(root)
    seen = {}

    def fake_get(url, params=None, headers=None, timeout=None):
        seen.update(url=url, headers=headers)
        return FakeResponse(200, {"nights": []})

    monkeypatch.setattr(polar.requests, "get", fake_get)
    assert polar.get("/users/sleep") == {"nights": []}
    assert seen["url"] == f"{polar.API_URL}/users/sleep"
    assert seen["headers"]["Authorization"] == f"Bearer {TOKEN}"


def test_get_bad_json_is_schema_error(root, monkeypatch):
    _write_token(root)
    monkeypatch.setattr(polar.requests, "get", lambda url, **kw: FakeResponse(200, ValueError("bad")))
    with pytest.raises(polar.PolarError) as err:
        polar.get("/users/sleep")
    assert err.value.error_type == "schema"


def test_get_network_failure_is_typed(root, monkeypatch):
    _write_token(root)

    def boom(url, **kw):
        raise requests.ConnectionError(f"boom {TOKEN}")

    monkeypatch.setattr(polar.requests, "get", boom)
    with pytest.raises(polar.PolarError) as err:
        polar.get("/users/sleep")
    assert err.value.error_type == "network" and TOKEN not in str(err.value)


def test_get_without_token_is_config_error(root):
    with pytest.raises(polar.PolarError) as err:
        polar.get("/users/sleep")
    assert err.value.error_type == "config" and "isn't connected" in err.value.message


def test_status_reports_connection(root):
    assert polar.token_status()["connected"] is False
    _write_token(root)
    status = polar.token_status()
    assert status["connected"] is True and status["user_id"] == "42" and status["expires_at"] is None
    assert TOKEN not in str(status)


def test_cli_auth_url_and_status(root):
    runner = CliRunner()
    result = runner.invoke(app, ["polar", "auth", "url"])
    assert result.exit_code == 0 and "client_id=cid" in result.stdout and SECRET not in result.stdout
    result = runner.invoke(app, ["polar", "auth", "status"])
    assert result.exit_code == 0 and '"connected": false' in result.stdout


def _token_ok_post(registration_status):
    def fake_post(url, timeout=None, **kwargs):
        if url == polar.TOKEN_URL:
            return FakeResponse(200, {"access_token": TOKEN, "x_user_id": 42, "expires_in": 1})
        return FakeResponse(registration_status, {})

    return fake_post


def test_save_failure_is_config_error_and_leaves_no_tmp(root, monkeypatch):
    monkeypatch.setattr(polar.requests, "post", _token_ok_post(201))

    def boom(self, target):
        raise PermissionError(f"denied {TOKEN}")

    monkeypatch.setattr(polar.Path, "replace", boom)
    with pytest.raises(polar.PolarError) as err:
        polar.exchange_code("abc")
    assert err.value.error_type == "config" and TOKEN not in str(err.value)
    assert not list((root / "config").glob("polar_token.local.*"))


def test_bad_secrets_yaml_does_not_echo_secret(root):
    (root / "config" / "secrets.local.yaml").write_text("polar:\n  client_secret: SUPERSECRET: bad\n", encoding="utf-8")
    with pytest.raises(polar.PolarError) as err:
        polar.authorization_url()
    assert err.value.error_type == "config" and "SUPERSECRET" not in str(err.value)


def test_bad_token_yaml_is_config_error(root):
    (root / "config" / "polar_token.local.yaml").write_text("access_token: SUPERSECRET: bad\n", encoding="utf-8")
    with pytest.raises(polar.PolarError) as err:
        polar.load_token()
    assert err.value.error_type == "config" and "SUPERSECRET" not in str(err.value)


def test_registration_failure_saves_no_token(root, monkeypatch):
    monkeypatch.setattr(polar.requests, "post", _token_ok_post(500))
    with pytest.raises(polar.PolarError) as err:
        polar.exchange_code("abc")
    assert polar.RECONNECT in str(err.value)
    assert not (root / "config" / "polar_token.local.yaml").exists()
    assert polar.token_status()["connected"] is False


def test_token_response_not_an_object_is_schema_error(root, monkeypatch):
    monkeypatch.setattr(polar.requests, "post", lambda url, timeout=None, **kw: FakeResponse(200, ["x"]))
    with pytest.raises(polar.PolarError) as err:
        polar.exchange_code("abc")
    assert err.value.error_type == "schema"


def test_cli_exchange_error_path_leaks_nothing(root, monkeypatch):
    monkeypatch.setattr(polar.requests, "post", lambda url, timeout=None, **kw: FakeResponse(400, {}))
    result = CliRunner().invoke(app, ["polar", "auth", "exchange", "--code", "x"])
    assert result.exit_code != 0
    assert '"error_type": "auth"' in result.stdout
    assert SECRET not in result.stdout


@pytest.mark.parametrize("content", ["- a\n- b\n", "polar: [1, 2]\n", "polar: oops\n"])
def test_secrets_wrong_shape_is_config_error(root, content):
    (root / "config" / "secrets.local.yaml").write_text(content, encoding="utf-8")
    with pytest.raises(polar.PolarError) as err:
        polar.authorization_url()
    assert err.value.error_type == "config"
