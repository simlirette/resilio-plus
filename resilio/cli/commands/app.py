"""resilio app - the HYROX app (Supabase): push the plan, read what the athlete logged."""

from __future__ import annotations

from datetime import date
from typing import Optional

import typer

from resilio.api import app as api
from resilio.cli.errors import api_result_to_envelope, get_exit_code_from_envelope
from resilio.cli.output import output_json

app = typer.Typer(help="HYROX app: plan push and app logs")


def _emit(result, message: str) -> None:
    envelope = api_result_to_envelope(result, success_message=message)
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))


@app.callback()
def app_callback() -> None:
    """HYROX app command group."""


@app.command(name="push")
def app_push_command(
    week: Optional[list[int]] = typer.Option(None, "--week", min=1, help="Plan week to push (repeatable)"),
    all_weeks: bool = typer.Option(False, "--all", help="Push every week of the plan"),
    dry_run: bool = typer.Option(False, "--dry-run", help="Build the rows without writing"),
    from_json: Optional[str] = typer.Option(
        None, "--from-json", help="Push the weeks of a weekly-plan JSON (preview; the plan file is untouched)"
    ),
) -> None:
    """Write the plan to the app: plan_meta (goal, phases, race run pace when known),
    every plan_weeks row, and the sessions of the given week(s).

    Idempotent (upserts). Sessions the coach no longer plans in a pushed week are removed;
    the athlete's logs are never touched.

    Examples:
        resilio app push --week 2
        resilio app push --all
        resilio app push --week 2 --dry-run
        resilio app push --from-json data/plans/auto_runs/2026-12-06.dry-run/weekly_plan_w2.json --dry-run
    """
    result = api.push_to_app(weeks=week, all_weeks=all_weeks, dry_run=dry_run, from_json=from_json)
    msg = ""
    if not api.is_app_error(result):
        per = ", ".join(
            f"week {n}: {c['run']} run / {c['strength']} lift / {c['hyrox']} HYROX" for n, c in result.by_week.items()
            if any(c.values())
        ) or "no sessions in the pushed week(s)"
        msg = (f"{'[dry-run] ' if dry_run else ''}App plan {result.plan_id}: {result.sessions_upserted} sessions "
               f"({per}), {result.sessions_removed} removed")
        if not dry_run:  # the Fitness inputs follow every real push; a failure is told, never a failed push
            fit = api.app_fitness()
            msg += f". {fit['message']}" if not api.is_app_error(fit) else f". Fitness not updated: {fit.message}"
    _emit(result, msg)


@app.command(name="fitness")
def app_fitness_command() -> None:
    """Send today's Fitness inputs to the app: the running estimate (VDOT, shown as VO2max), the race time at
    the goal's distance (10 km for HYROX or no goal) and the max heart rate (second-highest session max of
    12 months, 120-220 bpm). Also runs after every `resilio app push`.

    No running estimate: nothing is written and the reason is given.

    Example:
        resilio app fitness
    """
    r = api.app_fitness()
    _emit(r, "" if api.is_app_error(r) else r["message"])


@app.command(name="signals")
def app_signals_command(
    start: str = typer.Option(..., "--start", help="First day (YYYY-MM-DD)"),
    end: str = typer.Option(..., "--end", help="Last day (YYYY-MM-DD)"),
) -> None:
    """Missed (incl. cancelled), flagged, noted and moved sessions in the app between two dates.

    Example:
        resilio app signals --start 2026-11-30 --end 2026-12-06
    """
    try:
        a, b = date.fromisoformat(start), date.fromisoformat(end)
    except ValueError as exc:
        _emit(api.AppError("invalid_input", str(exc)), "")
        return
    result = api.get_week_signals(a, b)
    msg = ""
    if not api.is_app_error(result):
        msg = (f"App {a}..{b}: {len(result.missed)} missed, {len(result.flagged)} flagged, "
               f"{len(result.notes)} with notes, {len(result.moved)} moved")
    _emit(result, msg)


profile_app = typer.Typer(help="The athlete's Profile in the app (age, training days, longest session, place, injury, body weight)")
app.add_typer(profile_app, name="profile")


@profile_app.command(name="pull")
def profile_pull_command() -> None:
    """Copy the app's Profile into profile.yaml (the app is the source for these fields).

    No row in the app yet: create it from profile.yaml (age, training days, longest session; place empty).
    An empty app field never erases a coach value; an empty injury means none. The days not selected go to
    constraints.app_rest_days (an outer limit: unavailable_run_days and gym_days are never overwritten).
    The newest body weight goes to body_weight_kg / body_weight_day.

    Example:
        resilio app profile pull
    """
    r = api.pull_app_profile()
    msg = ""
    if not api.is_app_error(r):
        if r["created"]:
            msg = r["notes"][0]
        elif r["changes"]:
            msg = f"Profile updated from the app: {', '.join(r['changes'])}"
        else:
            msg = "Profile already matches the app"
        if r["warnings"]:
            msg = f"{msg}. WARNING: {' '.join(r['warnings'])}"
    _emit(r, msg)


bank_app = typer.Typer(help="Exercise bank: Hevy catalog + ENDUR exercises, for the app and the coach")
app.add_typer(bank_app, name="bank")


@bank_app.command(name="draft")
def bank_draft_command(
    endur: Optional[str] = typer.Option(None, "--endur", help="ENDUR raw folder"),
) -> None:
    """Write data/lifting/exercise_bank_review.yaml (links, families, kinds) to review. Never overwrites."""
    r = api.bank_draft(endur=endur)
    _emit(r, "" if api.is_app_error(r)
          else f"Review file {r['path']}: {r['links']} links, {r['families']} families")


@bank_app.command(name="build")
def bank_build_command(
    endur: Optional[str] = typer.Option(None, "--endur", help="ENDUR raw folder"),
) -> None:
    """Build data/lifting/exercise_bank.json; fails on duplicate or unreviewed near-duplicate names."""
    r = api.bank_build(endur=endur)
    _emit(r, "" if api.is_app_error(r) else
          f"Bank: {r['rows']} exercises ({r['endur_only']} without a Hevy id, "
          f"{r['not_counted']} not counted in volume)")


@bank_app.command(name="push")
def bank_push_command() -> None:
    """Write the built bank to the app (exercise_bank table)."""
    r = api.bank_push()
    _emit(r, "" if api.is_app_error(r)
          else f"App bank: {r['upserted']} upserted, {r['removed']} removed")
