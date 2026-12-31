"""
resilio approvals - Approval state management for progressive disclosure workflows.
"""

from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import typer

from resilio.cli.errors import get_exit_code_from_envelope
from resilio.cli.output import create_error_envelope, create_success_envelope, output_json
from resilio.core.state import load_approval_state, save_approval_state
from resilio.core.week_checks import file_sha256
from resilio.schemas.approvals import ApprovalState, DoneAnyway, WeeklyApproval
from resilio.schemas.repository import RepoError

app = typer.Typer(help="Manage approval state for planning workflows")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _load_or_default() -> tuple[Optional[ApprovalState], Optional[RepoError]]:
    result = load_approval_state()
    if isinstance(result, RepoError):
        return None, result
    if result is None:
        return ApprovalState(), None
    return result, None


@app.command(name="status")
def approvals_status_command(ctx: typer.Context) -> None:
    """Show current approval state (if any)."""
    result = load_approval_state()
    if isinstance(result, RepoError):
        envelope = create_error_envelope(
            error_type="validation",
            message=f"Failed to load approvals state: {result}",
            data={"path": getattr(result, "path", None)},
        )
        output_json(envelope)
        raise typer.Exit(code=get_exit_code_from_envelope(envelope))

    if result is None:
        envelope = create_success_envelope(
            message="Approval state not found",
            data={"exists": False, "state": None},
        )
        output_json(envelope)
        raise typer.Exit(code=0)

    envelope = create_success_envelope(
        message="Approval state loaded",
        data={"exists": True, "state": result},
    )
    output_json(envelope)
    raise typer.Exit(code=0)


@app.command(name="approve-vdot")
def approvals_approve_vdot_command(
    ctx: typer.Context,
    value: float = typer.Option(..., "--value", help="Approved baseline VDOT value"),
    timestamp: Optional[str] = typer.Option(
        None,
        "--timestamp",
        help="Override approval timestamp (ISO format). Defaults to now (UTC).",
    ),
) -> None:
    """Record baseline VDOT approval."""
    state, error = _load_or_default()
    if error:
        envelope = create_error_envelope(
            error_type="validation",
            message=f"Failed to load approvals state: {error}",
            data={"path": getattr(error, "path", None)},
        )
        output_json(envelope)
        raise typer.Exit(code=get_exit_code_from_envelope(envelope))

    state.approved_baseline_vdot = value
    state.vdot_approval_ts = timestamp or _now_iso()

    save_error = save_approval_state(state)
    if save_error:
        envelope = create_error_envelope(
            error_type="validation",
            message=f"Failed to save approvals state: {save_error}",
            data={"path": getattr(save_error, "path", None)},
        )
        output_json(envelope)
        raise typer.Exit(code=get_exit_code_from_envelope(envelope))

    # Sync approved VDOT to athlete profile
    try:
        from resilio.api.profile import update_profile
        from rich.console import Console

        console = Console()
        update_profile(vdot=float(value))
    except Exception as e:
        # Log warning but don't fail the approval
        console.print(f"[yellow]Warning: Failed to sync VDOT to profile: {e}[/yellow]")

    envelope = create_success_envelope(
        message="Baseline VDOT approved",
        data={"approved_baseline_vdot": value, "vdot_approval_ts": state.vdot_approval_ts},
    )
    output_json(envelope)
    raise typer.Exit(code=0)


@app.command(name="approve-macro")
def approvals_approve_macro_command(
    ctx: typer.Context,
    timestamp: Optional[str] = typer.Option(
        None,
        "--timestamp",
        help="Override approval timestamp (ISO format). Defaults to now (UTC).",
    ),
) -> None:
    """Record macro plan approval."""
    state, error = _load_or_default()
    if error:
        envelope = create_error_envelope(
            error_type="validation",
            message=f"Failed to load approvals state: {error}",
            data={"path": getattr(error, "path", None)},
        )
        output_json(envelope)
        raise typer.Exit(code=get_exit_code_from_envelope(envelope))

    state.macro_approved = True
    state.macro_approval_ts = timestamp or _now_iso()

    save_error = save_approval_state(state)
    if save_error:
        envelope = create_error_envelope(
            error_type="validation",
            message=f"Failed to save approvals state: {save_error}",
            data={"path": getattr(save_error, "path", None)},
        )
        output_json(envelope)
        raise typer.Exit(code=get_exit_code_from_envelope(envelope))

    envelope = create_success_envelope(
        message="Macro plan approved",
        data={"macro_approved": True, "macro_approval_ts": state.macro_approval_ts},
    )
    output_json(envelope)
    raise typer.Exit(code=0)


def _accepted_stops(points: list[str], file_path: Path, note: Optional[str]) -> list[DoneAnyway]:
    """``ID=reason`` pairs matched with the stops of ``validate-week``. ValueError with what is wrong."""
    if not points:
        return []
    if note and "standing approval" in note.lower():
        raise ValueError("Do it anyway is only possible in chat, never in the automated run")
    from resilio.api.plan import PlanError, validate_week_plan

    checked = validate_week_plan(str(file_path))
    if isinstance(checked, PlanError):
        raise ValueError(checked.message)
    stops = {s["id"]: s["message"] for s in checked.get("stops", [])}
    out = []
    for point in points:
        sid, _, reason = point.partition("=")
        if sid.strip() not in stops:
            raise ValueError(f"'{sid.strip()}' is not a stop of this file. Stops: {stops or 'none'}")
        if not reason.strip():
            raise ValueError(f"Write the athlete's reason: --anyway \"{sid.strip()}=reason\"")
        out.append(DoneAnyway(id=sid.strip(), stop=stops[sid.strip()], reason=reason.strip()))
    return out


@app.command(name="approve-week")
def approvals_approve_week_command(
    ctx: typer.Context,
    week: int = typer.Option(..., "--week", help="Approved week number"),
    file: str = typer.Option(
        ...,
        "--file",
        help="Path to approved weekly JSON payload",
    ),
    timestamp: Optional[str] = typer.Option(
        None,
        "--timestamp",
        help="Override approval timestamp (ISO format). Defaults to now (UTC).",
    ),
    note: Optional[str] = typer.Option(
        None,
        "--note",
        help="Approval note, e.g. 'standing approval - automated run'",
    ),
    anyway: list[str] = typer.Option(
        [],
        "--anyway",
        help="Stop the athlete accepts in chat, as 'ID=reason' (id from validate-week `stops`). Repeat per stop.",
    ),
) -> None:
    """Record weekly plan approval for this exact file: a later change, or a second save, needs a new approval."""
    file_path = Path(file)
    if not file_path.exists():
        envelope = create_error_envelope(
            error_type="not_found",
            message=f"Approved JSON file not found: {file}",
            data={"path": str(file_path.absolute())},
        )
        output_json(envelope)
        raise typer.Exit(code=2)

    state, error = _load_or_default()
    if error:
        envelope = create_error_envelope(
            error_type="validation",
            message=f"Failed to load approvals state: {error}",
            data={"path": getattr(error, "path", None)},
        )
        output_json(envelope)
        raise typer.Exit(code=get_exit_code_from_envelope(envelope))

    try:
        accepted = _accepted_stops(anyway, file_path, note)
    except ValueError as exc:
        output_json(create_error_envelope(error_type="validation", message=str(exc), data={"file": file}))
        raise typer.Exit(code=5)

    resolved = file_path.expanduser().resolve()
    state.weekly_approval = WeeklyApproval(
        week_number=week,
        approved_at=timestamp or _now_iso(),
        approved_file=str(resolved),
        note=note,
        file_sha256=file_sha256(resolved.read_bytes()),
        anyway=accepted,
    )

    save_error = save_approval_state(state)
    if save_error:
        envelope = create_error_envelope(
            error_type="validation",
            message=f"Failed to save approvals state: {save_error}",
            data={"path": getattr(save_error, "path", None)},
        )
        output_json(envelope)
        raise typer.Exit(code=get_exit_code_from_envelope(envelope))

    envelope = create_success_envelope(
        message=f"Week {week} approved",
        data={
            "week_number": week,
            "approved_file": str(resolved),
            "approved_at": state.weekly_approval.approved_at,
            "note": note,
            **({"done_anyway": [a.model_dump() for a in accepted]} if accepted else {}),
        },
    )
    output_json(envelope)
    raise typer.Exit(code=0)
