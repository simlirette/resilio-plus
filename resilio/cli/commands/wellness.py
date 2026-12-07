"""resilio wellness - Polar + Intervals.icu wellness into data/wellness/."""
from __future__ import annotations

import typer

from resilio.cli.errors import get_exit_code_from_envelope
from resilio.cli.output import create_error_envelope, create_success_envelope, output_json
from resilio.core.wellness_sync import rebuild, sync_all

app = typer.Typer(help="Wellness: Polar (primary) + Intervals.icu (history, Garmin)")


@app.command("sync")
def sync_command(
    full: bool = typer.Option(False, "--full", help="Intervals.icu: fetch the last 12 months"),
) -> None:
    """Fetch both sources, then rebuild the combined view."""
    report = sync_all(full=full)
    summary = ", ".join(f"{name} {'ok' if s['ok'] else 'failed'}" for name, s in report["sources"].items())
    if report["ok"]:
        envelope = create_success_envelope(
            f"Wellness synced ({summary}); {report['resolved_days']} days in the combined view.", report
        )
    else:
        failures = [s for s in report["sources"].values() if not s["ok"]]
        error_type = next((s["error_type"] for s in failures if s["error_type"] != "config"), failures[0]["error_type"])
        envelope = create_error_envelope(error_type, f"Wellness sync failed ({summary}).", report)
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))


@app.command("rebuild")
def rebuild_command() -> None:
    """Rebuild the combined view from the raw sources (no network)."""
    days, warnings = rebuild()
    envelope = create_success_envelope(
        f"Rebuilt the combined wellness view: {days} days.", {"resolved_days": days, "warnings": warnings}
    )
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))
