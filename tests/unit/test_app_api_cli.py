"""resilio app / lift sync (spec V2): API routing, Hevy flag, CLI envelopes, schema fields."""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest
from pydantic import ValidationError
from typer.testing import CliRunner

from resilio.api import app as app_api
from resilio.api import lifting as lift_api
from resilio.cli import app as cli
from resilio.core.applink.logs import AppLogSyncSummary
from resilio.core.applink.push import AppPushReport
from resilio.schemas.hyrox import HyroxSession
from resilio.schemas.lifting import ExercisePrescription, LiftingSyncSummary

runner = CliRunner()


def _plan() -> dict:
    week = {
        "week_number": 2, "phase": "base", "start_date": "2026-12-07", "end_date": "2026-12-13",
        "target_volume_km": 16.0, "is_recovery_week": False, "notes": None,
        "workout_structure_hints": {"quality": {"max_sessions": 1, "types": ["tempo"]},
                                    "long_run": {"emphasis": "easy", "pct_range": [20.0, 30.0], "target_km": None},
                                    "intensity_balance": {"low_intensity_pct": 0.8}},
        "workouts": [], "strength_sessions": [], "hyrox_sessions": [],
    }
    return {"id": "plan_x", "goal": {"type": "hyrox"}, "phases": [], "weeks": [week]}


# ------------------------------------------------------------------ push API


def test_push_unknown_week_is_not_found(monkeypatch):
    monkeypatch.setattr(app_api, "_plan_dict", _plan)
    err = app_api.push_to_app(weeks=[9])
    assert app_api.is_app_error(err) and err.error_type == "not_found"


def test_push_needs_a_week_or_all(monkeypatch):
    monkeypatch.setattr(app_api, "_plan_dict", _plan)
    err = app_api.push_to_app(weeks=[])
    assert app_api.is_app_error(err) and err.error_type == "validation"


def test_push_dry_run_needs_no_connection(monkeypatch):
    monkeypatch.setattr(app_api, "_plan_dict", _plan)
    monkeypatch.setattr(app_api, "_connect", lambda: pytest.fail("dry run must not connect"))
    monkeypatch.setattr(app_api, "race_run_pace", lambda: None)
    rep = app_api.push_to_app(weeks=[2], dry_run=True)
    assert isinstance(rep, AppPushReport) and rep.dry_run and rep.weeks == [2]


def test_push_from_json_overlays_the_generated_week(monkeypatch, tmp_path):
    monkeypatch.setattr(app_api, "_plan_dict", _plan)
    monkeypatch.setattr(app_api, "race_run_pace", lambda: None)
    week = {"weeks": [{
        "week_number": 2, "phase": "base", "start_date": "2026-12-07", "end_date": "2026-12-13",
        "target_volume_km": 4.0, "target_systemic_load_au": 200.0, "is_recovery_week": False,
        "workouts": [{"date": "2026-12-08", "day_of_week": 1, "workout_type": "easy", "distance_km": 4.0,
                      "target_rpe": 3, "pace_range": "6:50-7:20", "purpose": "Aerobic base", "phase": "base"}],
        "strength_sessions": [{"date": "2026-12-07", "day_of_week": 0, "session_type": "upper", "title": "Upper A",
                               "exercises": [{"exercise_template_id": "527DA061", "title": "Stretching",
                                              "kind": "mobility", "section": "cooldown", "sets": 1,
                                              "duration_seconds": 300}]}],
    }]}
    f = tmp_path / "weekly_plan_w2.json"
    f.write_text(json.dumps(week), encoding="utf-8")
    rep = app_api.push_to_app(dry_run=True, from_json=str(f))
    assert not app_api.is_app_error(rep), rep
    assert rep.weeks == [2] and rep.by_week[2] == {"run": 1, "strength": 1, "hyrox": 0}


def test_push_from_json_rejects_a_week_outside_the_plan(monkeypatch, tmp_path):
    monkeypatch.setattr(app_api, "_plan_dict", _plan)
    f = tmp_path / "w.json"
    f.write_text(json.dumps({"weeks": [{"week_number": 7}]}), encoding="utf-8")
    err = app_api.push_to_app(dry_run=True, from_json=str(f))
    assert app_api.is_app_error(err) and err.error_type == "not_found"


def test_race_pace_only_for_singles(monkeypatch):
    import resilio.api.hyrox as hx

    monkeypatch.setattr(hx, "get_hyrox_profile", lambda: SimpleNamespace(format="doubles"))
    monkeypatch.setattr(hx, "check_goal", lambda: {"goal_pace_s_per_km": 232})
    assert app_api.race_run_pace() is None
    monkeypatch.setattr(hx, "get_hyrox_profile", lambda: SimpleNamespace(format="singles"))
    assert app_api.race_run_pace() == "3:52"


# ------------------------------------------------------------------ lift sync routing


def _app_ok():
    return AppLogSyncSummary(fetched=2, added=1, total_app_workouts=1)


def test_lift_sync_reads_only_the_app_when_hevy_is_off(monkeypatch):
    monkeypatch.setenv("RESILIO_HEVY_ENABLED", "0")
    monkeypatch.setattr(lift_api, "sync_hevy", lambda full=False: pytest.fail("Hevy is off"))
    monkeypatch.setattr(app_api, "sync_app_lifting", _app_ok)
    rep = lift_api.sync_lifting()
    assert rep.sources == ["app"] and rep.app["added"] == 1 and rep.hevy is None


def test_lift_sync_reads_hevy_too_when_enabled(monkeypatch):
    monkeypatch.setenv("RESILIO_HEVY_ENABLED", "1")
    monkeypatch.setattr(lift_api, "sync_hevy", lambda full=False: LiftingSyncSummary(mode="incremental", added=2))
    monkeypatch.setattr(app_api, "sync_app_lifting", _app_ok)
    rep = lift_api.sync_lifting()
    assert rep.sources == ["app", "hevy"] and rep.hevy.added == 2


def test_lift_sync_app_failure_is_an_error(monkeypatch):
    monkeypatch.setenv("RESILIO_HEVY_ENABLED", "0")
    monkeypatch.setattr(app_api, "sync_app_lifting", lambda: app_api.AppError("auth", "refused"))
    err = lift_api.sync_lifting()
    assert lift_api.is_lift_error(err) and err.error_type == "auth" and "HYROX app" in err.message


def test_lift_push_and_template_sync_refuse_while_hevy_is_off(monkeypatch):
    monkeypatch.setenv("RESILIO_HEVY_ENABLED", "0")
    monkeypatch.setattr(lift_api, "_client", lambda: pytest.fail("no Hevy call"))
    monkeypatch.setattr(lift_api, "_load_plan", lambda: SimpleNamespace(weeks=[SimpleNamespace(
        week_number=1, strength_sessions=[SimpleNamespace(exercises=[1])])]))
    assert lift_api.push_lifting_week(1).error_type == "config"
    assert lift_api.sync_exercise_templates().error_type == "config"


def test_hevy_flag_defaults_off(monkeypatch):
    monkeypatch.delenv("RESILIO_HEVY_ENABLED", raising=False)
    assert lift_api._hevy_enabled() is False  # repo settings: lifting.hevy_enabled: false


# ------------------------------------------------------------------ CLI


def test_cli_app_push_message(monkeypatch):
    rep = AppPushReport(plan_id="plan_x", weeks=[2], sessions_upserted=9, sessions_removed=1,
                        by_week={2: {"run": 3, "strength": 5, "hyrox": 1}})
    monkeypatch.setattr(app_api, "push_to_app", lambda **kw: rep)
    res = runner.invoke(cli, ["app", "push", "--week", "2"])
    body = json.loads(res.output)
    assert res.exit_code == 0 and body["ok"]
    assert "week 2: 3 run / 5 lift / 1 HYROX" in body["message"] and "1 removed" in body["message"]


def test_cli_app_push_error_exit(monkeypatch):
    monkeypatch.setattr(app_api, "push_to_app", lambda **kw: app_api.AppError("config", "Missing hyrox_app"))
    res = runner.invoke(cli, ["app", "push", "--all"])
    assert res.exit_code != 0 and json.loads(res.output)["error_type"] == "config"


def test_cli_app_signals_bad_date():
    res = runner.invoke(cli, ["app", "signals", "--start", "2026-13-01", "--end", "2026-12-06"])
    assert res.exit_code != 0 and json.loads(res.output)["ok"] is False


def test_cli_lift_sync_message(monkeypatch):
    monkeypatch.setattr(lift_api, "sync_lifting", lambda full=False: lift_api.LiftSyncReport(
        sources=["app"], app=_app_ok().model_dump()))
    res = runner.invoke(cli, ["lift", "sync"])
    body = json.loads(res.output)
    assert res.exit_code == 0 and "App sync: +1 new" in body["message"] and "Hevy" not in body["message"]


# ------------------------------------------------------------------ schema (coach writes structure)


def test_exercise_section_values():
    e = ExercisePrescription(exercise_template_id="527DA061", title="Stretching", kind="mobility", sets=1,
                             duration_seconds=300, section="cooldown")
    assert e.section == "cooldown"
    with pytest.raises(ValidationError):
        ExercisePrescription(exercise_template_id="x", title="x", sets=1, rep_range=[5, 8], section="finisher")


def test_hyrox_session_warmup_and_cooldown_items():
    h = HyroxSession(date="2026-12-09", day_of_week=2, week_number=2, kind="technique", duration_minutes=45,
                     target_rpe=5, warmup=[{"title": "Air bike + mobility", "duration_seconds": 600, "intensity": "easy"}],
                     cooldown=[{"title": "Stretching", "duration_seconds": 300}])
    dumped = h.model_dump(mode="json")
    assert dumped["warmup"][0]["intensity"] == "easy" and dumped["cooldown"][0]["title"] == "Stretching"
    with pytest.raises(ValidationError):
        HyroxSession(date="2026-12-09", day_of_week=2, week_number=2, kind="technique", duration_minutes=45,
                     target_rpe=5, warmup=[{"title": "Sled", "load_kg": 100}])


def test_validator_warns_without_section_or_cooldown():
    from datetime import date

    from resilio.core.lifting.prescription import validate_lifting_week
    from resilio.schemas.lifting import LiftingProfile
    from resilio.schemas.plan import StrengthSession

    ex = ExercisePrescription(exercise_template_id="3D0C7C75", title="Goblet Squat", sets=2, rep_range=[6, 8],
                              target_rir=2)
    s = StrengthSession(date=date(2026, 12, 7), day_of_week=0, session_type="legs", week_number=2, title="Legs",
                        exercises=[ex])
    # A plan that uses no sections at all stays silent (all "main", as before V2).
    silent = validate_lifting_week([s], [], {}, LiftingProfile(), date(2026, 12, 7), 2)
    assert not any("no section" in w or "no cool-down" in w for w in silent.warnings)
    # Once the plan uses sections, an unsectioned exercise and a missing cool-down warn.
    mixed = s.model_copy(update={"exercises": [ex, ex.model_copy(update={"title": "Lunge", "section": "main"})]})
    res = validate_lifting_week([mixed], [], {}, LiftingProfile(), date(2026, 12, 7), 2)
    assert any("no section" in w for w in res.warnings) and any("no cool-down" in w for w in res.warnings)
    done = s.model_copy(update={"exercises": [ex.model_copy(update={"section": "main"}), ExercisePrescription(
        exercise_template_id="527DA061", title="Stretching", kind="mobility", sets=1, duration_seconds=300,
        section="cooldown")]})
    res2 = validate_lifting_week([done], [], {}, LiftingProfile(), date(2026, 12, 7), 2)
    assert not any("no section" in w or "no cool-down" in w for w in res2.warnings)
