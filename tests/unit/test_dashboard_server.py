import pytest
from fastapi.testclient import TestClient

from resilio.dashboard import server, sync
from tests.unit.dashboard_helpers import athlete, TODAY  # noqa: F401

LOCAL = "127.0.0.1:8420"
TAILNET = "pc.example.ts.net"
LOGIN = "me@example.com"


@pytest.fixture
def client(athlete, tmp_path):
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("<h1>app</h1>", encoding="utf-8")
    app = server.create_app(
        static_dir=static, port=8420, tailscale_host=TAILNET, tailscale_logins={LOGIN}, today=lambda: TODAY,
    )
    return TestClient(app, base_url=f"http://{LOCAL}")


def test_get_routes_return_envelope(client):
    for path in ("/api/today", "/api/calendar?month=2030-01", "/api/plan", "/api/progress", "/api/sources"):
        response = client.get(path)
        assert response.status_code == 200, path
        body = response.json()
        assert body["ok"] is True and body["schema_version"] == "1.0"


def test_static_index_served(client):
    assert "app" in client.get("/").text


def test_no_cors_headers(client):
    response = client.get("/api/today", headers={"Origin": "http://evil.test"})
    assert "access-control-allow-origin" not in response.headers


def test_unknown_host_rejected(client):
    assert client.get("/api/today", headers={"Host": "evil.test"}).status_code == 403
    assert client.get("/api/today", headers={"Host": "localhost:8420"}).status_code == 403


def test_tailscale_requires_allowed_login(client):
    assert client.get("/api/today", headers={"Host": TAILNET}).status_code == 403
    bad = {"Host": TAILNET, "Tailscale-User-Login": "other@example.com"}
    assert client.get("/api/today", headers=bad).status_code == 403
    ok = {"Host": TAILNET, "Tailscale-User-Login": LOGIN}
    assert client.get("/api/today", headers=ok).status_code == 200


def test_login_header_on_local_host_must_also_match(client):
    bad = {"Tailscale-User-Login": "other@example.com"}
    assert client.get("/api/today", headers=bad).status_code == 403


@pytest.mark.parametrize("method", ["put", "patch", "delete"])
def test_other_methods_rejected(client, method):
    assert getattr(client, method)("/api/today").status_code == 405


def test_post_elsewhere_rejected(client):
    assert client.post("/api/today").status_code == 405


SYNC_HEADERS = {"Origin": f"http://{LOCAL}", "X-Resilio-Sync": "1"}


def test_sync_requires_origin_and_header(client, monkeypatch):
    monkeypatch.setattr(server, "run_sync", lambda: {"Strava": {"ok": True, "error": None}})
    assert client.post("/api/sync").status_code == 403
    assert client.post("/api/sync", headers={"X-Resilio-Sync": "1"}).status_code == 403
    assert client.post("/api/sync", headers={"Origin": f"http://{LOCAL}"}).status_code == 403
    assert client.post("/api/sync", headers={**SYNC_HEADERS, "Origin": "http://evil.test"}).status_code == 403
    response = client.post("/api/sync", headers=SYNC_HEADERS)
    assert response.status_code == 200
    assert response.json()["data"]["results"]["Strava"]["ok"] is True


def test_sync_overlap_returns_409(client, monkeypatch):
    def running():
        raise sync.SyncRunning

    monkeypatch.setattr(server, "run_sync", running)
    assert client.post("/api/sync", headers=SYNC_HEADERS).status_code == 409


def test_bad_month_is_client_error(client):
    assert client.get("/api/calendar?month=nope").status_code == 400


def test_proxied_request_needs_allowed_login_even_with_local_host(client):
    proxied = {"X-Forwarded-For": "100.64.0.9"}
    assert client.get("/api/today", headers=proxied).status_code == 403
    assert client.get("/", headers={"X-Forwarded-Host": TAILNET}).status_code == 403
    allowed = {"X-Forwarded-For": "100.64.0.9", "Tailscale-User-Login": LOGIN}
    assert client.get("/api/today", headers=allowed).status_code == 200
