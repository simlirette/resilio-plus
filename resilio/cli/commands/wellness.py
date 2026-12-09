"""resilio wellness - copy the cloud wellness (Polar + Intervals.icu, via Supabase) into data/wellness/."""
from __future__ import annotations

import typer

from resilio.cli.errors import get_exit_code_from_envelope
from resilio.cli.output import create_error_envelope, create_success_envelope, output_json
from resilio.core.applink.client import AppLinkError
from resilio.core.wellness_sync import push_history, sync_all

app = typer.Typer(help="Wellness: cloud copy (Polar primary + Intervals.icu)")


@app.command("sync")
def sync_command() -> None:
    """Copy wellness from Supabase into data/wellness/ (the cloud function fetches the providers)."""
    report = sync_all()
    if report["ok"]:
        envelope = create_success_envelope(f"Wellness copied from the cloud: {report['resolved_days']} days.", report)
    else:
        envelope = create_error_envelope(report["error_type"], f"Wellness sync failed: {report['message']}", report)
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))


@app.command("push-history")
def push_history_command() -> None:
    """One-time: upload data/wellness/sources/ to the cloud and rebuild every day there."""
    try:
        data = push_history()
        envelope = create_success_envelope(f"Uploaded {data['raw_rows']} raw rows; cloud rebuilt.", data)
    except AppLinkError as exc:
        envelope = create_error_envelope(exc.kind, exc.message)
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))
