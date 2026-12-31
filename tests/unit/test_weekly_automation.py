"""Weekly automation: gate limits, audit, approval note, calendar alert."""

from __future__ import annotations

import importlib.util
import json
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
import yaml
from typer.testing import CliRunner

from resilio.cli.commands import approvals as approvals_commands
from resilio.cli.commands import calendar as calendar_commands
from resilio.schemas.approvals import ApprovalState, WeeklyApproval
from resilio.schemas.config import GoogleCalendarSettings

REPO = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("weekly_gate", REPO / "scripts" / "automation" / "weekly_gate.py")
assert _spec is not None and _spec.loader is not None
gate = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gate)  # type: ignore[union-attr]

HINTS = {
    "quality": {"max_sessions": 1, "types": ["intervals", "strides_only"]},
    "long_run": {"emphasis": "easy", "pct_range": [28.0, 33.0], "target_km": None},
    "intensity_balance": {"low_intensity_pct": 0.88},
}


def _macro_week(number: int, start: str, end: str, km: float, workouts=None) -> dict:
    return {
        "week_number": number,
        "phase": "build",
        "start_date": start,
        "end_date": end,
        "target_volume_km": km,
        "target_systemic_load_au": 182.0,
        "workout_structure_hints": HINTS,
        "workouts": workouts or [],
        "strength_sessions": [],
        "is_recovery_week": True,
        "notes": "Build phase",
    }


def _plan() -> dict:
    return {
        "goal": {"type": "half_marathon"},
        "start_date": "2026-10-19",
        "end_date": "2027-01-03",
        "total_weeks": 11,
        "phases": [{"phase": "build"}],
        "weeks": [
            _macro_week(7, "2026-11-30", "2026-12-06", 20.0, [{"date": "2026-12-01", "workout_type": "easy", "distance_km": 5.0}]),
            _macro_week(8, "2026-12-07", "2026-12-13", 18.0),
        ],
    }


def _week_json(km: float, workouts: list[dict], hints=HINTS, load=182.0) -> dict:
    return {
        "weeks": [
            {
                "week_number": 8,
                "phase": "build",
                "start_date": "2026-12-07",
                "end_date": "2026-12-13",
                "target_volume_km": km,
                "target_systemic_load_au": load,
                "workout_structure_hints": hints,
                "is_recovery_week": True,
                "workouts": workouts,
            }
        ]
    }


def _easy(day: str, km: float) -> dict:
    return {"date": day, "workout_type": "easy", "distance_km": km}


@pytest.fixture
def run_env(tmp_path, monkeypatch):
    plan_path = tmp_path / "current_plan.yaml"
    approvals_path = tmp_path / "approvals.json"
    plan_path.write_text(yaml.safe_dump(_plan()), encoding="utf-8")
    approvals_path.write_text(json.dumps({"macro_approved": True}), encoding="utf-8")
    run_dir = tmp_path / "run"
    (run_dir / "snapshot").mkdir(parents=True)
    (run_dir / "snapshot" / "current_plan.yaml").write_text(plan_path.read_text(), encoding="utf-8")
    (run_dir / "snapshot" / "approvals.json").write_text(approvals_path.read_text(), encoding="utf-8")
    monkeypatch.setattr(gate, "PLAN_PATH", plan_path)
    monkeypatch.setattr(gate, "APPROVALS_PATH", approvals_path)
    monkeypatch.setattr(
        gate,
        "run_cli",
        lambda args, timeout=900: {"rc": 0, "ok": True, "message": "valid", "data": {"errors": [], "warnings": []}},
    )
    ctx = {
        "mode": "live",
        "run_dir": str(run_dir),
        "target_week_start": "2026-12-07",
        "target_week_end": "2026-12-13",
        "target_week": {"week_number": 8},
        "blockers": [],
        "snapshot": {"plan_sha256": gate.sha256(plan_path), "approvals_sha256": gate.sha256(approvals_path)},
    }
    return SimpleNamespace(ctx=ctx, run_dir=run_dir, plan_path=plan_path, approvals_path=approvals_path, tmp=tmp_path)


def _write_week(env, payload: dict) -> Path:
    path = env.run_dir / "weekly_plan_w8.json"
    path.write_text(json.dumps(payload), encoding="utf-8")
    return path


# --- dates and notes -----------------------------------------------------------


@pytest.mark.parametrize(
    "run_date, expected",
    [("2026-12-06", "2026-12-07"), ("2026-12-07", "2026-12-07"), ("2026-12-09", "2026-12-14")],
)
def test_target_monday(run_date, expected):
    assert gate.target_monday(date.fromisoformat(run_date)).isoformat() == expected


def test_health_hits_word_boundaries():
    assert gate.health_hits("Left knee pain after the long run") == ["pain"]
    assert gate.health_hits("Hill drills, felt strong") == []
    assert gate.health_hits("Un peu de douleur au mollet") == ["douleur"]


def test_hevy_description_keeps_only_quoted_notes():
    text = 'Logged with hevyapp.com\n\nSquat\nSet 1: 100 kg x 5\n"Knee sore on last set"\n'
    assert gate.health_hits(gate.strip_hevy_log(text)) == ["sore"]
    assert gate.strip_hevy_log("Felt great").startswith("Felt")


# --- limit check ----------------------------------------------------------------


def test_check_passes_within_limits(run_env):
    week = _week_json(19.5, [_easy("2026-12-08", 6.0), _easy("2026-12-10", 6.0), _easy("2026-12-13", 7.5)])
    result = gate.check_week(_write_week(run_env, week), run_env.ctx)
    assert result["passed"], result["violations"]
    assert result["summary"]["volume_delta_pct"] == pytest.approx(8.3)


def test_check_rejects_volume_beyond_ten_percent(run_env):
    week = _week_json(20.0, [_easy("2026-12-08", 10.0), _easy("2026-12-13", 10.0)])
    result = gate.check_week(_write_week(run_env, week), run_env.ctx)
    assert not result["passed"]
    assert any("limit +-10%" in v for v in result["violations"])


def test_check_rejects_raised_intensity(run_env):
    workouts = [
        {"date": "2026-12-08", "workout_type": "tempo", "distance_km": 6.0},
        {"date": "2026-12-10", "workout_type": "intervals", "distance_km": 6.0},
        _easy("2026-12-13", 6.0),
    ]
    result = gate.check_week(_write_week(run_env, _week_json(18.0, workouts)), run_env.ctx)
    joined = " ".join(result["violations"])
    assert "2 quality sessions, macro allows 1" in joined
    assert "tempo" in joined


def test_check_rejects_changed_macro_fields(run_env):
    week = _week_json(18.0, [_easy("2026-12-08", 9.0), _easy("2026-12-13", 9.0)], hints={"quality": {"max_sessions": 3}})
    week["weeks"][0]["is_recovery_week"] = False
    result = gate.check_week(_write_week(run_env, week), run_env.ctx)
    joined = " ".join(result["violations"])
    assert "is_recovery_week" in joined
    assert "workout_structure_hints differ" in joined


def test_check_rejects_systemic_load_increase(run_env):
    week = _week_json(18.0, [_easy("2026-12-08", 9.0), _easy("2026-12-13", 9.0)], load=230.0)
    result = gate.check_week(_write_week(run_env, week), run_env.ctx)
    assert any("Systemic load" in v for v in result["violations"])


def test_check_fails_when_validate_week_fails(run_env, monkeypatch):
    monkeypatch.setattr(
        gate,
        "run_cli",
        lambda args, timeout=900: {"rc": 1, "ok": False, "message": "1 error", "data": {"errors": [{"message": "dup day"}]}},
    )
    week = _week_json(18.0, [_easy("2026-12-08", 9.0), _easy("2026-12-13", 9.0)])
    result = gate.check_week(_write_week(run_env, week), run_env.ctx)
    assert not result["passed"]
    assert any("validate-week failed" in v for v in result["violations"])


# --- approve --------------------------------------------------------------------


def test_approve_refuses_dry_run(run_env, capsys):
    run_env.ctx["mode"] = "dry"
    (run_env.run_dir / "context.json").write_text(json.dumps(run_env.ctx), encoding="utf-8")
    path = _write_week(run_env, _week_json(18.0, [_easy("2026-12-08", 9.0), _easy("2026-12-13", 9.0)]))
    rc = gate.main(["approve", "--run-dir", str(run_env.run_dir), "--file", str(path)])
    assert rc == 1
    assert "dry run" in capsys.readouterr().out


def test_approve_records_standing_note(run_env, monkeypatch):
    calls: list[list[str]] = []

    def fake_cli(args, timeout=900):
        calls.append(args)
        return {"rc": 0, "ok": True, "message": "ok", "data": {"errors": [], "warnings": []}}

    monkeypatch.setattr(gate, "run_cli", fake_cli)
    (run_env.run_dir / "context.json").write_text(json.dumps(run_env.ctx), encoding="utf-8")
    path = _write_week(run_env, _week_json(18.0, [_easy("2026-12-08", 9.0), _easy("2026-12-13", 9.0)]))
    assert gate.main(["approve", "--run-dir", str(run_env.run_dir), "--file", str(path)]) == 0
    approve = [c for c in calls if c[:2] == ["approvals", "approve-week"]][0]
    assert approve[approve.index("--note") + 1] == gate.STANDING_NOTE
    assert json.loads((run_env.run_dir / "approval.json").read_text())["week_number"] == 8


# --- audit ----------------------------------------------------------------------


def test_audit_dry_run_requires_untouched_plan(run_env):
    run_env.ctx["mode"] = "dry"
    assert gate.audit(run_env.ctx, run_env.run_dir)["ok"]
    plan = _plan()
    plan["weeks"][1]["workouts"] = [_easy("2026-12-08", 18.0)]
    run_env.plan_path.write_text(yaml.safe_dump(plan), encoding="utf-8")
    result = gate.audit(run_env.ctx, run_env.run_dir)
    assert not result["ok"] and "Dry run changed the plan file" in result["problems"]


def test_audit_rejects_change_outside_target_week(run_env):
    plan = _plan()
    plan["weeks"][0]["target_volume_km"] = 30.0
    run_env.plan_path.write_text(yaml.safe_dump(plan), encoding="utf-8")
    result = gate.audit(run_env.ctx, run_env.run_dir)
    assert not result["ok"]
    assert any("Week 7 changed" in p for p in result["problems"])
    assert any("without a gate approval" in p for p in result["problems"])


def test_audit_accepts_approved_target_week(run_env):
    workouts = [_easy("2026-12-08", 9.0), _easy("2026-12-13", 9.0)]
    path = _write_week(run_env, _week_json(18.0, workouts))
    (run_env.run_dir / "approval.json").write_text(
        json.dumps({"week_number": 8, "file": str(path), "file_sha256": gate.sha256(path), "note": gate.STANDING_NOTE}),
        encoding="utf-8",
    )
    run_env.approvals_path.write_text(
        json.dumps({"macro_approved": True, "weekly_approval": {"week_number": 8, "note": gate.STANDING_NOTE}}),
        encoding="utf-8",
    )
    plan = _plan()
    plan["weeks"][1]["workouts"] = workouts
    run_env.plan_path.write_text(yaml.safe_dump(plan), encoding="utf-8")
    result = gate.audit(run_env.ctx, run_env.run_dir)
    assert result["ok"], result["problems"]


def _applied(run_env, approved: dict, saved: dict) -> dict:
    path = _write_week(run_env, {"weeks": [approved]})
    (run_env.run_dir / "approval.json").write_text(
        json.dumps({"week_number": 8, "file": str(path), "file_sha256": gate.sha256(path), "note": gate.STANDING_NOTE}),
        encoding="utf-8")
    run_env.approvals_path.write_text(
        json.dumps({"macro_approved": True, "weekly_approval": {"week_number": 8, "note": gate.STANDING_NOTE}}),
        encoding="utf-8")
    plan = _plan()
    plan["weeks"][1].update(saved)
    run_env.plan_path.write_text(yaml.safe_dump(plan), encoding="utf-8")
    return gate.audit(run_env.ctx, run_env.run_dir)


def test_audit_compares_every_session_with_the_approved_week(run_env):
    runs = [_easy("2026-12-08", 9.0), _easy("2026-12-13", 9.0)]
    gym = [{"date": "2026-12-09", "title": "Upper", "exercises": [{"title": "Bench", "sets": 3}]}]
    approved = {**_week_json(18.0, runs)["weeks"][0], "strength_sessions": gym, "hyrox_sessions": []}
    assert _applied(run_env, approved, {"workouts": runs, "strength_sessions": gym})["ok"]
    moved = [_easy("2026-12-10", 9.0), _easy("2026-12-13", 9.0)]                      # same km, same count
    assert not _applied(run_env, approved, {"workouts": moved, "strength_sessions": gym})["ok"]
    assert not _applied(run_env, approved, {"workouts": runs, "strength_sessions": []})["ok"]
    back = [{"date": "2026-12-10", "kind": "brick"}]                                  # a removed session came back
    assert not _applied(run_env, approved, {"workouts": runs, "strength_sessions": gym, "hyrox_sessions": back})["ok"]


def test_check_never_accepts_do_it_anyway(run_env, monkeypatch):
    done = {"errors": [], "warnings": [], "done_anyway": [{"stop": "too many km", "reason": "camp"}]}
    monkeypatch.setattr(gate, "run_cli", lambda args, timeout=900: {"rc": 0, "ok": True, "message": "valid", "data": done})
    week = _week_json(18.0, [_easy("2026-12-08", 9.0), _easy("2026-12-13", 9.0)])
    result = gate.check_week(_write_week(run_env, week), run_env.ctx)
    assert not result["passed"] and any("too many km" in v for v in result["violations"])


def test_check_uses_the_macro_km_when_the_week_was_already_changed(run_env):
    snap = run_env.run_dir / "snapshot" / "current_plan.yaml"
    plan = _plan()
    plan["weeks"][1].update(target_volume_km=19.5, macro_volume_km=18.0)
    snap.write_text(yaml.safe_dump(plan), encoding="utf-8")
    week = _week_json(21.0, [_easy("2026-12-08", 10.5), _easy("2026-12-13", 10.5)])
    assert not gate.check_week(_write_week(run_env, week), run_env.ctx)["passed"]


def test_missed_hyrox_sessions_count(monkeypatch):
    replies = {"plan": {"executions": []}, "hyrox": {"sessions": [
        {"date": "2026-12-02", "kind": "brick", "status": "missed"}, {"date": "2026-12-04", "kind": "brick", "status": "matched"}]}}
    monkeypatch.setattr(gate, "run_cli", lambda args, timeout=900: {"rc": 0, "ok": True, "message": "", "data": replies[args[0]]})
    out = gate.missed_sessions({"week_number": 7, "hyrox_sessions": [{}, {}]}, date(2026, 12, 6))
    assert (out["due"], out["missed"]) == (2, 1)


def test_precheck_acwr_is_a_note_never_a_stop(run_env, monkeypatch):
    def fake_cli(args, timeout=900, env=None):
        data = {("status",): {"acwr": {"value": 2.4}}, ("profile", "get"): {"constraints": {}}}.get(tuple(args), {})
        return {"rc": 0, "ok": True, "message": "ok", "data": data}

    monkeypatch.setattr(gate, "run_cli", fake_cli)
    monkeypatch.setattr(gate, "AUTO_RUNS", run_env.tmp / "auto")
    monkeypatch.setattr(gate, "google_enabled", lambda: False)
    monkeypatch.setattr(gate, "app_signals", lambda *_a: {"ok": True})
    assert gate.main(["precheck", "--run-date", "2026-12-06", "--mode", "dry"]) == 0
    ctx = json.loads((run_env.tmp / "auto" / "2026-12-06.dry-run" / "context.json").read_text(encoding="utf-8"))
    assert ctx["acwr"] == 2.4
    assert not any("ACWR" in b for b in ctx["blockers"]) and any("ACWR 2.40" in n for n in ctx["notes"])


def test_restore_snapshot_rolls_back(run_env):
    original = run_env.plan_path.read_text()
    run_env.plan_path.write_text("tampered: true\n", encoding="utf-8")
    gate.restore_snapshot(run_env.run_dir)
    assert run_env.plan_path.read_text() == original


# --- approvals --note -----------------------------------------------------------


def test_weekly_approval_note_round_trip():
    approval = WeeklyApproval(week_number=8, approved_at="2026-12-06T07:30:00Z", approved_file="x.json", note="n")
    assert WeeklyApproval.model_validate(approval.model_dump()).note == "n"
    assert WeeklyApproval(week_number=8, approved_at="t", approved_file="x").note is None


def test_approve_week_cli_saves_note(tmp_path, monkeypatch):
    saved: dict = {}
    week_file = tmp_path / "w8.json"
    week_file.write_text("{}", encoding="utf-8")
    monkeypatch.setattr(approvals_commands, "_load_or_default", lambda: (ApprovalState(), None))
    monkeypatch.setattr(approvals_commands, "save_approval_state", lambda state: saved.setdefault("state", state) and None)
    from resilio.cli import app

    result = CliRunner().invoke(
        app,
        ["approvals", "approve-week", "--week", "8", "--file", str(week_file), "--note", "standing approval"],
    )
    assert result.exit_code == 0, result.output
    assert saved["state"].weekly_approval.note == "standing approval"
    assert json.loads(result.output)["data"]["note"] == "standing approval"


# --- calendar alert -------------------------------------------------------------


def _patch_config(monkeypatch):
    settings = GoogleCalendarSettings(enabled=True, timezone="Europe/Prague")
    monkeypatch.setattr(
        calendar_commands,
        "load_config",
        lambda _root: SimpleNamespace(settings=SimpleNamespace(google_calendar=settings)),
    )


def test_alert_dry_run_builds_local_time_event(tmp_path, monkeypatch):
    _patch_config(monkeypatch)
    env = calendar_commands.create_alert_event(
        tmp_path, on_date="2026-12-06", at_time="18:00", title="Resilio: review week 8", description="why", dry_run=True
    )
    assert env.ok
    event = env.data["event"]
    assert event["start"]["dateTime"] == "2026-12-06T18:00:00+01:00"
    assert "resilio_managed" not in event["extendedProperties"]["private"]


def test_alert_is_created_once(tmp_path, monkeypatch):
    _patch_config(monkeypatch)
    client = MagicMock()
    client.ensure_calendar.return_value = "cal"
    client.find_events_by_property.side_effect = [[], [{"id": "evt1"}]]
    client.create_event.return_value = {"id": "evt1"}
    monkeypatch.setattr("resilio.core.google_calendar.GoogleCalendarClient", lambda *_a: client)
    kwargs: dict = {"on_date": "2026-12-06", "at_time": "18:00", "title": "Resilio: review week 8", "description": "why"}
    first = calendar_commands.create_alert_event(tmp_path, **kwargs)
    second = calendar_commands.create_alert_event(tmp_path, **kwargs)
    assert first.data["created"] is True and second.data["created"] is False
    client.authenticate.assert_called_with(interactive=False)
    assert client.create_event.call_count == 1
