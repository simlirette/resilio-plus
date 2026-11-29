"""Serve dashboard data and the built UI on 127.0.0.1."""
from __future__ import annotations

from dataclasses import asdict
from datetime import date
from pathlib import Path
from typing import Callable, Optional

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from resilio.cli.output import create_error_envelope, create_success_envelope, to_json_serializable
from resilio.dashboard import read_model
from resilio.dashboard.sync import SyncRunning, run_sync

SYNC_PATH = "/api/sync"
SAFE_METHODS = {"GET", "HEAD"}


def _reply(envelope, status: int = 200) -> JSONResponse:
    return JSONResponse(to_json_serializable(asdict(envelope)), status_code=status)


def _ok(data, message: str = "ok") -> JSONResponse:
    return _reply(create_success_envelope(message, data))


def _error(error_type: str, message: str, status: int) -> JSONResponse:
    return _reply(create_error_envelope(error_type, message), status)


def create_app(
    static_dir: Path,
    port: int,
    tailscale_host: Optional[str] = None,
    tailscale_logins: Optional[set[str]] = None,
    google_production: bool = False,
    today: Callable[[], date] = date.today,
) -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    local_host = f"127.0.0.1:{port}"
    allowed_hosts = {local_host}
    if tailscale_host:
        allowed_hosts.add(tailscale_host)
    logins = tailscale_logins or set()

    @app.middleware("http")
    async def guard(request: Request, call_next):
        host = request.headers.get("host", "")
        if host not in allowed_hosts:
            return _error("forbidden", "Unknown host.", 403)
        login = request.headers.get("tailscale-user-login")
        # A forwarding header means a proxy such as Tailscale Serve, whatever Host claims.
        proxied = "x-forwarded-for" in request.headers or "x-forwarded-host" in request.headers
        if (host == tailscale_host or login or proxied) and login not in logins:
            return _error("forbidden", "This account can't open the dashboard.", 403)
        method, path = request.method, request.url.path
        if method not in SAFE_METHODS and not (method == "POST" and path == SYNC_PATH):
            return _error("method", "Not allowed.", 405)
        if method == "POST":
            origins = {f"http://{host}", f"https://{host}"}
            if request.headers.get("origin") not in origins or request.headers.get("x-resilio-sync") != "1":
                return _error("forbidden", "Sync must come from the dashboard.", 403)
        return await call_next(request)

    @app.get("/api/today")
    def get_today():
        return _ok(read_model.today_page(today()))

    @app.get("/api/calendar")
    def get_calendar(month: Optional[str] = None):
        day = today()
        data = read_model.calendar_page(month or day.strftime("%Y-%m"), day)
        if data.get("error"):
            return _error("validation", data["error"], 400)
        return _ok(data)

    @app.get("/api/plan")
    def get_plan():
        return _ok(read_model.plan_page(today()))

    @app.get("/api/progress")
    def get_progress():
        return _ok(read_model.progress_page(today()))

    @app.get("/api/sources")
    def get_sources():
        return _ok(read_model.sources_page(today(), google_production))

    @app.post(SYNC_PATH)
    def post_sync():
        try:
            return _ok({"results": run_sync()}, "Sync finished")
        except SyncRunning:
            return _error("busy", "A sync is already running.", 409)

    app.mount("/", StaticFiles(directory=static_dir, html=True), name="ui")
    return app
