"""resilio wellness - read wellness data from Intervals.icu."""
from __future__ import annotations

import typer

from resilio.cli.errors import get_exit_code_from_envelope
from resilio.cli.output import create_error_envelope, create_success_envelope, output_json
from resilio.core.intervals import IntervalsError, sync_wellness

app = typer.Typer(help="Wellness data from Intervals.icu")


@app.command("sync")
def sync_command(
    full: bool = typer.Option(False, "--full", help="Fetch the last 12 months"),
) -> None:
    """Fetch wellness days into data/wellness/."""
    try:
        report = sync_wellness(full=full)
        envelope = create_success_envelope(f"Synced {report['days']} wellness days.", report)
    except IntervalsError as exc:
        envelope = create_error_envelope(exc.error_type, exc.message)
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))
