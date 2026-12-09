"""resilio polar - connect Polar AccessLink (Polar Loop wellness)."""
from __future__ import annotations

from typing import Callable

import typer

from resilio.cli.errors import get_exit_code_from_envelope
from resilio.cli.output import create_error_envelope, create_success_envelope, output_json
from resilio.core import polar
from resilio.core.polar import PolarError

app = typer.Typer(help="Polar AccessLink (Polar Loop wellness)")
auth_app = typer.Typer(help="Connect Polar")
app.add_typer(auth_app, name="auth")


def _emit(message: str, build: Callable[[], dict]) -> None:
    try:
        envelope = create_success_envelope(message, build())
    except PolarError as exc:
        envelope = create_error_envelope(exc.error_type, exc.message)
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))


def _store() -> polar.SupabaseTokenStore:
    from resilio.core.applink.client import AppLinkError, connect
    try:
        db, athlete_id = connect()
    except AppLinkError as exc:
        raise PolarError("config", f"HYROX app link not configured ({exc.kind}).") from None
    return polar.SupabaseTokenStore(db, athlete_id)


@auth_app.command("url")
def url_command() -> None:
    """Print the Polar authorization URL."""
    _emit("Open the URL, approve, then copy the code from the localhost address bar.",
          lambda: {"url": polar.authorization_url(), "redirect_uri": polar.REDIRECT_URI,
                   "next": "resilio polar auth exchange --code CODE"})


@auth_app.command("exchange")
def exchange_command(code: str = typer.Option(..., "--code", help="Code from the redirect URL")) -> None:
    """Exchange the code, register the Polar user, store the token in Supabase."""
    _emit("Polar connected.", lambda: polar.exchange_code(code, _store()))


@auth_app.command("status")
def status_command() -> None:
    """Show whether Polar is connected (never prints the token)."""
    _emit("Polar connection status.", lambda: polar.token_status(_store()))


@auth_app.command("move-token")
def move_token_command() -> None:
    """One-time: move the slice-1 local token file into Supabase."""
    _emit("Polar token moved to Supabase.", lambda: polar.move_legacy_token(_store()))
