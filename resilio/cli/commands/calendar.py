"""
resilio calendar - Google Calendar sync commands.

resilio calendar auth    — one-time browser OAuth flow
resilio calendar sync    — push plan to "Resilio Training" calendar
resilio calendar alert   — one-off reminder event (e.g. automation blocked)
"""

from pathlib import Path
from typing import Iterable, Optional

import typer

from resilio.cli.errors import (
    EXIT_AUTH_FAILURE,
    EXIT_CONFIG_MISSING,
    EXIT_SUCCESS,
    get_exit_code_from_envelope,
)
from resilio.cli.output import (
    OutputEnvelope,
    create_error_envelope,
    create_success_envelope,
    output_json,
)
from resilio.core.config import ConfigError, load_config

app = typer.Typer(help="Sync training plan to Google Calendar")


def _get_client_and_settings(repo_root: Path):
    """Load config + build GoogleCalendarClient. Returns (client, settings) or raises."""
    from resilio.core.google_calendar import GoogleCalendarClient

    config_result = load_config(repo_root)
    if isinstance(config_result, ConfigError):
        raise typer.Exit(code=EXIT_CONFIG_MISSING)

    settings = config_result.settings.google_calendar
    credentials_path = repo_root / settings.credentials_path
    token_path = repo_root / settings.token_path

    client = GoogleCalendarClient(credentials_path, token_path)
    return client, settings


CALENDAR_OFF = (
    "Google Calendar is off: the BASE app shows the plan "
    "(set google_calendar.enabled: true in config/settings.yaml to use it again)"
)


def sync_current_plan(
    repo_root: Path,
    weeks: Optional[int] = None,
    *,
    week_numbers: Optional[Iterable[int]] = None,
    dry_run: bool = False,
    force: bool = False,
    interactive_auth: bool = True,
) -> OutputEnvelope:
    """Synchronize selected future plan weeks and return a CLI envelope.

    ``week_numbers`` is used by automatic plan-write hooks so a newly added or
    modified week is synchronized even when it falls beyond the normal rolling
    window. Manual syncs omit it and retain the configured weeks-ahead behavior.
    """
    from datetime import date

    from resilio.api.plan import PlanError, get_current_plan
    from resilio.core.calendar_sync import PlanToCalendarSync
    from resilio.core.google_calendar import (
        GoogleCalendarAuthError,
        GoogleCalendarClient,
        GoogleCalendarError,
    )

    config_result = load_config(repo_root)
    if isinstance(config_result, ConfigError):
        return create_error_envelope(
            error_type="config",
            message="Failed to load config",
            data={"next_steps": "Run: resilio init"},
        )

    settings = config_result.settings.google_calendar
    if not settings.enabled:
        return create_success_envelope(message=CALENDAR_OFF, data={"enabled": False, "weeks_synced": 0})
    plan = get_current_plan()
    if isinstance(plan, PlanError):
        return create_error_envelope(
            error_type="not_found",
            message=f"No plan: {plan.message}",
            data={"next_steps": "Generate a plan first"},
        )

    today = date.today()
    requested_week_numbers = set(week_numbers) if week_numbers is not None else None
    if requested_week_numbers is not None:
        target_weeks = [
            week
            for week in plan.weeks
            if week.week_number in requested_week_numbers and week.end_date >= today
        ]
    else:
        weeks_ahead = weeks if weeks is not None else settings.sync_weeks_ahead
        target_weeks = [week for week in plan.weeks if week.end_date >= today][:weeks_ahead]

    if not target_weeks:
        return create_success_envelope(
            message="No upcoming weeks in plan window",
            data={
                "inserted": 0,
                "patched": 0,
                "deleted": 0,
                "skipped": 0,
                "errors": [],
                "weeks_synced": 0,
                "dry_run": dry_run,
            },
        )

    credentials_path = repo_root / settings.credentials_path
    token_path = repo_root / settings.token_path
    state_path = repo_root / settings.state_path
    client = GoogleCalendarClient(credentials_path, token_path)

    if not dry_run:
        try:
            client.authenticate(interactive=interactive_auth)
        except GoogleCalendarAuthError as exc:
            return create_error_envelope(
                error_type="auth",
                message=str(exc),
                data={"next_steps": "Run: resilio calendar auth"},
            )

    syncer = PlanToCalendarSync(client, settings, state_path)
    try:
        report = syncer.sync(target_weeks, dry_run=dry_run, force=force)
    except GoogleCalendarError as exc:
        return create_error_envelope(error_type="api", message=str(exc))

    data = {
        "inserted": report.inserted,
        "patched": report.patched,
        "deleted": report.deleted,
        "skipped": report.skipped,
        "errors": report.errors,
        "weeks_synced": len(target_weeks),
        "dry_run": dry_run,
    }
    if report.errors:
        return create_error_envelope(
            error_type="api",
            message=f"Calendar sync incomplete: {report.summary()}",
            data=data,
        )

    return create_success_envelope(
        message=f"Calendar sync {'(dry-run) ' if dry_run else ''}complete: {report.summary()}",
        data=data,
    )


@app.command(name="auth")
def auth_command(ctx: typer.Context) -> None:
    """Authorise resilio to access Google Calendar (opens browser on first run)."""
    from resilio.core.google_calendar import GoogleCalendarAuthError

    cli_ctx = ctx.obj
    repo_root = cli_ctx.repo_root or Path.cwd()

    try:
        client, _ = _get_client_and_settings(repo_root)
        client.authenticate()
    except GoogleCalendarAuthError as exc:
        envelope = create_error_envelope(
            error_type="auth",
            message=str(exc),
            data={"next_steps": "Check credentials.json exists in repo root"},
        )
        output_json(envelope)
        raise typer.Exit(code=EXIT_AUTH_FAILURE)

    envelope = create_success_envelope(
        message="Google Calendar authenticated",
        data={"next_steps": ["Run: resilio calendar sync"]},
    )
    output_json(envelope)
    raise typer.Exit(code=EXIT_SUCCESS)


@app.command(name="sync")
def sync_command(
    ctx: typer.Context,
    weeks: int = typer.Option(
        None, "--weeks", "-w", help="Weeks ahead to sync (default from settings)"
    ),
    dry_run: bool = typer.Option(
        False, "--dry-run", help="Show planned changes without calling API"
    ),
    force: bool = typer.Option(
        False, "--force", help="Ignore local state cache, re-evaluate all events"
    ),
    week: Optional[list[int]] = typer.Option(
        None, "--week", help="Sync only this plan week number (repeatable)"
    ),
    no_browser: bool = typer.Option(
        False,
        "--no-browser",
        help="Never open the OAuth browser flow; fail with an auth error instead",
    ),
) -> None:
    """Push training plan (runs + gym) to Google Calendar."""
    cli_ctx = ctx.obj
    repo_root = cli_ctx.repo_root or Path.cwd()
    envelope = sync_current_plan(
        repo_root,
        weeks,
        week_numbers=week or None,
        dry_run=dry_run,
        force=force,
        interactive_auth=not no_browser,
    )
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))


ALERT_PROPERTY = "resilio_alert"


def create_alert_event(
    repo_root: Path,
    *,
    on_date: str,
    at_time: str,
    title: str,
    description: str,
    duration_min: int = 30,
    dry_run: bool = False,
    interactive_auth: bool = False,
) -> OutputEnvelope:
    """Create one reminder event in the Resilio calendar, at most once per date+title.

    Alerts carry ``resilio_alert`` instead of ``resilio_managed``, so a plan sync
    never patches or deletes them. Re-running with the same date and title
    returns the existing event instead of creating a duplicate.
    """
    import hashlib
    from datetime import date, datetime, timedelta
    from zoneinfo import ZoneInfo

    from resilio.core.google_calendar import (
        GoogleCalendarAuthError,
        GoogleCalendarClient,
        GoogleCalendarError,
    )

    try:
        day = date.fromisoformat(on_date)
        hour, minute = (int(part) for part in at_time.split(":"))
    except ValueError:
        return create_error_envelope(
            error_type="invalid_input",
            message="Use --date YYYY-MM-DD and --time HH:MM",
        )

    config_result = load_config(repo_root)
    if isinstance(config_result, ConfigError):
        return create_error_envelope(
            error_type="config",
            message="Failed to load config",
            data={"next_steps": "Run: resilio init"},
        )
    settings = config_result.settings.google_calendar
    if not settings.enabled:
        return create_success_envelope(message=CALENDAR_OFF, data={"enabled": False, "created": False})
    tz = settings.timezone
    start = datetime(day.year, day.month, day.day, hour, minute, tzinfo=ZoneInfo(tz))
    end = start + timedelta(minutes=duration_min)
    key = hashlib.sha1(f"{on_date}|{title}".encode("utf-8")).hexdigest()[:16]
    event = {
        "summary": title,
        "description": description,
        "start": {"dateTime": start.isoformat(), "timeZone": tz},
        "end": {"dateTime": end.isoformat(), "timeZone": tz},
        "reminders": {"useDefault": True},
        "extendedProperties": {"private": {ALERT_PROPERTY: key}},
    }
    if dry_run:
        return create_success_envelope(
            message="Alert (dry-run): no event created",
            data={"dry_run": True, "event": event},
        )

    client = GoogleCalendarClient(
        repo_root / settings.credentials_path, repo_root / settings.token_path
    )
    try:
        client.authenticate(interactive=interactive_auth)
        calendar_id = client.ensure_calendar(settings.calendar_name)
        day_start = datetime(day.year, day.month, day.day, tzinfo=ZoneInfo(tz))
        existing = client.find_events_by_property(
            calendar_id,
            ALERT_PROPERTY,
            key,
            day_start.isoformat(),
            (day_start + timedelta(days=1)).isoformat(),
        )
        if existing:
            return create_success_envelope(
                message="Alert already exists",
                data={"dry_run": False, "created": False, "event_id": existing[0].get("id")},
            )
        created = client.create_event(calendar_id, event)
    except GoogleCalendarAuthError as exc:
        return create_error_envelope(
            error_type="auth",
            message=str(exc),
            data={"next_steps": "Run: resilio calendar auth"},
        )
    except GoogleCalendarError as exc:
        return create_error_envelope(error_type="api", message=str(exc))

    return create_success_envelope(
        message=f"Alert created: {title}",
        data={"dry_run": False, "created": True, "event_id": created.get("id")},
    )


@app.command(name="alert")
def alert_command(
    ctx: typer.Context,
    on_date: str = typer.Option(..., "--date", help="Event date (YYYY-MM-DD)"),
    at_time: str = typer.Option(..., "--time", help="Local start time (HH:MM)"),
    title: str = typer.Option(..., "--title", help="Event title"),
    description: str = typer.Option("", "--description", help="Event description"),
    duration_min: int = typer.Option(30, "--duration-min", help="Duration in minutes"),
    dry_run: bool = typer.Option(False, "--dry-run", help="Build the event, do not create it"),
) -> None:
    """Create a one-off reminder in the Resilio calendar (never opens a browser)."""
    cli_ctx = ctx.obj
    repo_root = cli_ctx.repo_root or Path.cwd()
    envelope = create_alert_event(
        repo_root,
        on_date=on_date,
        at_time=at_time,
        title=title,
        description=description,
        duration_min=duration_min,
        dry_run=dry_run,
    )
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))
