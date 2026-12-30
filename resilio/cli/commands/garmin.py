"""resilio garmin - Garmin Personal API (read only): does Garmin return VO2max?"""

from __future__ import annotations

from datetime import date

import typer

from resilio.cli.errors import get_exit_code_from_envelope
from resilio.cli.output import create_error_envelope, create_success_envelope, output_json
from resilio.core import garmin
from resilio.core.garmin import GarminError

app = typer.Typer(help="Garmin Personal API (read only)")


@app.callback()
def garmin_callback() -> None:
    """Garmin command group."""


def _client() -> garmin.GarminClient:
    return garmin.GarminClient(garmin.api_key())


def _today() -> date:
    return date.today()


@app.command("probe")
def probe_command(days: int = typer.Option(90, "--days", min=1, max=365, help="Days to look back, today included")) -> None:
    """List the VO2max values Garmin returns for the last N days, with their dates. Read only.

    With no value, the answer's field names are listed (never their values). The key and the token are
    never printed.

    Example:
        resilio garmin probe
    """
    try:
        r = garmin.probe(_client(), _today(), days=days)
        vals = r["values"]
        if vals:
            last = vals[-1]
            msg = (f"Garmin returned {len(vals)} VO2max value{'s' if len(vals) != 1 else ''} from {r['start']} to {r['end']}; "
                   f"newest {last['value']} on {last['day']}")
        else:
            msg = f"Garmin returned no VO2max from {r['start']} to {r['end']} ({r['requests']} requests)"
        envelope = create_success_envelope(msg, r)
    except GarminError as exc:
        envelope = create_error_envelope(exc.kind, exc.message)
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))
