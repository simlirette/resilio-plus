"""resilio dashboard - serve the personal dashboard on this machine."""
from __future__ import annotations

from datetime import date, datetime
from pathlib import Path
from typing import Optional
from zoneinfo import ZoneInfo

import typer
import uvicorn

from resilio.cli.output import create_error_envelope, create_success_envelope, output_json
from resilio.core.config import ConfigError, load_config

app = typer.Typer(help="Personal dashboard")
STATIC_DIR = Path(__file__).resolve().parents[2] / "dashboard" / "static"
DEFAULT_PORT = 8420


def _today_fn():
    config = load_config()
    tz = None if isinstance(config, ConfigError) else getattr(
        getattr(config.settings, "google_calendar", None), "timezone", None
    )

    def today() -> date:
        return datetime.now(ZoneInfo(tz)).date() if tz else date.today()

    return today


def _fail(message: str) -> None:
    output_json(create_error_envelope("config", message))
    raise typer.Exit(code=1)


@app.command("serve")
def serve_command(
    port: int = typer.Option(DEFAULT_PORT, "--port"),
    tailscale_host: Optional[str] = typer.Option(None, "--tailscale-host", help="Machine name on the tailnet"),
    tailscale_login: Optional[str] = typer.Option(None, "--tailscale-login", help="Tailscale account allowed in"),
    google_production: bool = typer.Option(False, "--google-production", help="The Google app has been published"),
) -> None:
    """Serve the dashboard on 127.0.0.1."""
    # Imported here: server imports resilio.cli.output, which loads this module.
    from resilio.dashboard.server import create_app

    if not (STATIC_DIR / "index.html").exists():
        _fail("The dashboard isn't built. Run: pnpm --filter @resilio/dashboard build")
    if tailscale_host and not tailscale_login:
        _fail("Using --tailscale-host also requires --tailscale-login.")
    application = create_app(
        static_dir=STATIC_DIR,
        port=port,
        tailscale_host=tailscale_host,
        tailscale_logins={tailscale_login} if tailscale_login else set(),
        google_production=google_production,
        today=_today_fn(),
    )
    output_json(create_success_envelope("Dashboard running", {"url": f"http://127.0.0.1:{port}"}))
    uvicorn.run(application, host="127.0.0.1", port=port, log_level="warning")
