"""Weekly automation x HYROX app (spec V2): app signals in the gate, app push next to calendar sync."""

from __future__ import annotations

import argparse
import importlib.util
import json
from pathlib import Path

import pytest
import yaml

REPO = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("weekly_gate_app", REPO / "scripts" / "automation" / "weekly_gate.py")
assert _spec is not None and _spec.loader is not None
gate = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gate)  # type: ignore[union-attr]

HINTS = {"quality": {"max_sessions": 1, "types": ["tempo"]},
         "long_run": {"emphasis": "easy", "pct_range": [20.0, 30.0], "target_km": None},
         "intensity_balance": {"low_intensity_pct": 0.8}}


def _plan() -> dict:
    last = {
        "week_number": 1, "phase": "base", "start_date": "2026-11-30", "end_date": "2026-12-06",
        "target_volume_km": 14.0, "workout_structure_hints": HINTS, "is_recovery_week": False,
        "workouts": [{"id": "w_1", "date": "2026-12-01", "workout_type": "easy", "distance_km": 3.5}],
        "strength_sessions": [{"id": "s_1", "date": "2026-11-30", "title": "Legs + abs"},
                              {"id": "s_2", "date": "2026-12-01", "title": "Push"}],
        "hyrox_sessions": [{"id": "h_1", "date": "2026-12-02", "title": "HYROX technique"}],
    }
    nxt = {"week_number": 2, "phase": "base", "start_date": "2026-12-07", "end_date": "2026-12-13",
           "target_volume_km": 16.0, "workout_structure_hints": HINTS, "is_recovery_week": False,
           "workouts": [], "strength_sessions": []}
    return {"start_date": "2026-11-30", "end_date": "2027-04-17", "weeks": [last, nxt]}


def _sig(log_id, day, title, status, notes="", flag=False, kind="strength", pid=None):
    return {"log_id": log_id, "planned_session_id": pid, "date": day, "kind": kind, "title": title,
            "status": status, "flag_for_coach": flag, "rpe": None, "notes": notes}


def _signals(flagged_note: str | None = None) -> dict:
    notes = [_sig("log_s_1", "2026-11-30", "Legs + abs", "done", "Right knee OK. No pain.", pid="s_1")]
    flagged = []
    if flagged_note is not None:
        f = _sig("log_w_1", "2026-12-01", "Easy run", "done", flagged_note, flag=True, kind="run", pid="w_1")
        flagged.append(f)
        notes.append(f)
    missed = [_sig("log_h_1", "2026-12-02", "HYROX technique", "missed", "Gym closed", kind="hyrox", pid="h_1")]
    notes.append(missed[0])
    return {"start": "2026-11-30", "end": "2026-12-05", "missed": missed, "flagged": flagged, "notes": notes,
            "done_planned_ids": ["s_1"] + (["w_1"] if flagged_note is not None else []),
            "missed_planned_ids": ["h_1"]}


@pytest.fixture
def env(tmp_path, monkeypatch):
    plan_path = tmp_path / "current_plan.yaml"
    plan_path.write_text(yaml.safe_dump(_plan()), encoding="utf-8")
    approvals = tmp_path / "approvals.json"
    approvals.write_text(json.dumps({"macro_approved": True}), encoding="utf-8")
    monkeypatch.setattr(gate, "PLAN_PATH", plan_path)
    monkeypatch.setattr(gate, "APPROVALS_PATH", approvals)
    monkeypatch.setattr(gate, "AUTO_RUNS", tmp_path / "auto_runs")
    monkeypatch.setattr(gate, "google_enabled", lambda: False)
    monkeypatch.setattr(gate, "google_auth_check", lambda: pytest.fail("Google is off: it must not be contacted"))
    state = {"signals": _signals(), "calls": [], "memories": [], "activities": []}

    def fake_cli(args, timeout=900, env=None):
        state["calls"].append((list(args), env))
        ok = lambda data, msg="ok": {"rc": 0, "ok": True, "message": msg, "data": data}  # noqa: E731
        key = tuple(args[:2])
        if key == ("app", "signals"):
            return ok(state["signals"], "App signals")
        if key == ("lift", "sync"):
            return ok({"sources": ["app"]}, "App sync: +1 new")
        if key == ("plan", "week-execution"):
            return ok({"executions": [{"date": "2026-12-01", "workout_type": "easy", "matched": False}]})
        if key == ("lift", "adherence"):  # Push not done; Legs done (from the app's workout file)
            return ok({"sessions": [{"date": "2026-11-30", "title": "Legs + abs", "status": "completed"},
                                    {"date": "2026-12-01", "title": "Push", "status": "missed"}]})
        if key == ("hyrox", "adherence"):  # no Strava activity matched; the app says why
            return ok({"sessions": [{"date": "2026-12-02", "title": "HYROX technique", "status": "missed"}]})
        if args[0] == "status":
            return ok({"acwr": {"value": 1.1}, "date": "2026-12-05"})
        if key == ("memory", "list"):
            return ok({"memories": state["memories"]})
        if key == ("activity", "list"):
            return ok({"activities": state["activities"]})
        return ok({})

    monkeypatch.setattr(gate, "run_cli", fake_cli)
    return state


def _precheck(state) -> dict:
    rc = gate.cmd_precheck(argparse.Namespace(run_date="2026-12-06", mode="dry"))
    assert rc == 0
    return json.loads((gate.run_dir_for(gate.date(2026, 12, 6), "dry") / "context.json").read_text(encoding="utf-8"))


def test_precheck_syncs_lifting_from_the_app_without_a_hevy_key(env, monkeypatch):
    monkeypatch.delenv("HEVY_API_KEY", raising=False)
    ctx = _precheck(env)
    assert ctx["sync"]["lifting"]["ok"] and "hevy" not in ctx["sync"]
    assert not any("Hevy" in b or "Lifting" in b for b in ctx["blockers"])


def test_google_is_only_checked_when_on(env, monkeypatch):
    ctx = _precheck(env)
    assert "google_calendar" not in ctx["sync"] and not any("Google" in b for b in ctx["blockers"])
    monkeypatch.setattr(gate, "google_enabled", lambda: True)
    monkeypatch.setattr(gate, "google_auth_check", lambda: {"ok": False, "message": "expired"})
    assert "Google Calendar auth failed: expired" in _precheck(env)["blockers"]


def test_blocked_run_with_google_off_makes_no_calendar_alert(env, monkeypatch):
    env["signals"] = _signals(flagged_note="Calf pain at 2 km, stopped")
    _precheck(env)
    monkeypatch.setattr("resilio.cli.commands.calendar.create_alert_event", lambda *a, **k: pytest.fail("no alert"))
    assert gate.cmd_finalize(argparse.Namespace(run_date="2026-12-06", mode="dry", coach_exit=None, coach_skipped=True)) == 0
    report = gate.report_path_for(gate.date(2026, 12, 6), "dry").read_text(encoding="utf-8")
    assert "would block" in report and "Calendar" not in report
    assert "BASE shows" in report


def test_precheck_puts_app_signals_in_context_and_window(env):
    ctx = _precheck(env)
    calls = [a for a, _ in env["calls"] if a[:2] == ["app", "signals"]]
    assert calls == [["app", "signals", "--start", "2026-11-30", "--end", "2026-12-05"]]
    assert ctx["app"]["ok"] and ctx["app"]["missed"][0]["notes"] == "Gym closed"
    assert ctx["app"]["notes"][0]["health_words"] == []  # "No pain" is a negation


def test_unflagged_no_pain_note_does_not_block(env):
    ctx = _precheck(env)
    assert not any("pain" in b or "Flagged" in b or "Health" in b for b in ctx["blockers"])


def test_flagged_health_note_blocks(env):
    env["signals"] = _signals(flagged_note="Calf pain at 2 km, stopped")
    ctx = _precheck(env)
    assert any("Flagged for the coach" in b and "pain" in b for b in ctx["blockers"])


def test_flagged_note_without_health_word_does_not_block(env):
    env["signals"] = _signals(flagged_note="Can we move Thursday's run to Friday?")
    assert _precheck(env)["blockers"] == []


def test_app_status_wins_in_the_missed_count(env):
    env["signals"] = _signals(flagged_note="Felt easy")  # run logged done in the app (no Strava match)
    adherence = _precheck(env)["last_week_adherence"]
    by = {(s["kind"], s["date"]): s for s in adherence["sessions"]}
    assert by[("run", "2026-12-01")]["missed"] is False and by[("run", "2026-12-01")]["app"] == "done"
    assert by[("hyrox", "2026-12-02")]["missed"] is True and by[("hyrox", "2026-12-02")]["app"] == "missed"
    assert by[("lift", "2026-12-01")]["missed"] is True  # Push: not logged anywhere
    assert adherence["missed"] == 2 and adherence["due"] == 4


def test_unreadable_app_blocks(env, monkeypatch):
    real = gate.run_cli

    def failing(args, timeout=900, env=None):
        if args[:2] == ["app", "signals"]:
            return {"rc": 1, "ok": False, "message": "Supabase refused the service-role key (401)", "data": None}
        return real(args, timeout, env)

    monkeypatch.setattr(gate, "run_cli", failing)
    ctx = _precheck(env)
    assert any("HYROX app logs" in b for b in ctx["blockers"])


def _moved(pid, kind, title, a, b, note=""):
    return {"planned_session_id": pid, "kind": kind, "title": title, "from_date": a, "to_date": b, "note": note,
            "moved_at": "2026-12-01T08:00:00Z"}


def test_moved_run_counts_on_its_new_day(env):
    """Run planned Tue, moved to Thu: due on Thu (not missed on Tue); the app logged it done."""
    sig = _signals(flagged_note="Felt easy")
    sig["moved"] = [_moved("w_1", "run", "Easy run", "2026-12-01", "2026-12-03", "too cold")]
    env["signals"] = sig
    adherence = _precheck(env)["last_week_adherence"]
    runs = [s for s in adherence["sessions"] if s["kind"] == "run"]
    assert runs == [{"kind": "run", "date": "2026-12-03", "type": "easy", "missed": False, "app": "done", "moved_from": "2026-12-01"}]
    assert adherence["due"] == 4


def test_session_moved_past_the_run_date_is_not_due_yet(env):
    sig = _signals()
    sig["moved"] = [_moved("s_2", "strength", "Push", "2026-12-01", "2026-12-06")]  # run date = 6 Dec
    env["signals"] = sig
    adherence = _precheck(env)["last_week_adherence"]
    assert ("lift", "2026-12-01") not in {(s["kind"], s["date"]) for s in adherence["sessions"]}
    assert adherence["due"] == 3 and adherence["missed"] == 2  # unmatched run + HYROX missed in the app


def test_moves_are_in_the_context_and_the_report():
    sig = _signals()
    sig["moved"] = [_moved("w_1", "run", "Easy run · 3.5 km", "2026-12-01", "2026-12-02", "too cold")]
    lines = "\n".join(gate.app_report_lines({"ok": True, **sig}))
    assert "with notes, 1 moved" in lines
    assert "moved Easy run · 3.5 km 2026-12-01 -> 2026-12-02: too cold" in lines


def test_coach_prompt_explains_moves_and_cancelled_runs():
    text = (REPO / "scripts" / "automation" / "weekly_adjust_prompt.md").read_text(encoding="utf-8")
    assert "`moved`" in text and "to_date" in text and "cancelled" in text


# ------------------------------------------------------------------ finalize: app push


def test_live_apply_pushes_the_week(env, tmp_path):
    res = gate.push_week_to_app("live", "applied", 2, False, tmp_path, {})
    assert res["ok"] and res["target"] == "athlete"
    assert env["calls"][-1] == (["app", "push", "--week", "2"], None)


def test_live_roll_back_pushes_the_restored_week(env, tmp_path):
    assert gate.push_week_to_app("live", "blocked", 2, True, tmp_path, {})["target"] == "athlete"


def test_live_blocked_without_change_pushes_nothing(env, tmp_path):
    assert gate.push_week_to_app("live", "blocked", 2, False, tmp_path, {}) is None
    assert env["calls"] == []


def test_live_run_without_a_push_still_sends_the_fitness_inputs(env):
    res = gate.send_fitness("live", None)
    assert res == {"ok": True, "message": "ok"}
    assert env["calls"][-1] == (["app", "fitness"], None)


def test_fitness_rides_on_the_push_and_never_runs_in_a_dry_run(env):
    assert gate.send_fitness("live", {"ok": True, "message": "pushed", "target": "athlete"}) is None
    assert gate.send_fitness("dry", None) is None
    assert gate.send_fitness("dry", {"ok": True, "message": "preview", "target": "preview"}) is None
    assert env["calls"] == []


def test_a_failed_fitness_send_is_only_a_line_in_the_report(env, monkeypatch):
    monkeypatch.setattr(gate, "run_cli", lambda args, **kw: {"rc": 1, "ok": False, "message": "No running estimate", "data": None})
    assert gate.send_fitness("live", None) == {"ok": False, "message": "No running estimate"}
    assert gate.fitness_line({"ok": False, "message": "No running estimate"}) == "- Fitness to the app: not updated - No running estimate"
    assert gate.fitness_line({"ok": True, "message": "Fitness sent"}) == "- Fitness to the app: ok - Fitness sent"


def test_dry_run_previews_the_generated_week(env, tmp_path, monkeypatch):
    monkeypatch.delenv("RESILIO_APP_STAGING_EMAIL", raising=False)
    f = tmp_path / "weekly_plan_w2.json"
    f.write_text("{}", encoding="utf-8")
    res = gate.push_week_to_app("dry", "would_apply", 2, False, tmp_path, {})
    assert res["target"] == "preview"
    assert env["calls"][-1] == (["app", "push", "--from-json", str(f), "--dry-run"], None)


def test_dry_run_pushes_to_staging_login_when_set(env, tmp_path, monkeypatch):
    monkeypatch.setenv("RESILIO_APP_STAGING_EMAIL", "staging@example.invalid")
    f = tmp_path / "weekly_plan_w2.json"
    f.write_text("{}", encoding="utf-8")
    res = gate.push_week_to_app("dry", "would_apply", 2, False, tmp_path, {"file": str(f)})
    assert res["target"] == "staging"
    assert env["calls"][-1] == (["app", "push", "--from-json", str(f)], {"HYROX_ATHLETE_EMAIL": "staging@example.invalid"})


def test_dry_run_without_a_generated_week_pushes_nothing(env, tmp_path):
    assert gate.push_week_to_app("dry", "would_block", 2, False, tmp_path, {}) is None


def test_report_lines_list_missed_flagged_and_notes():
    sig = _signals(flagged_note="Calf pain")
    for s in sig["notes"]:
        s["health_words"] = gate.health_hits(s["notes"])
    lines = gate.app_report_lines({"ok": True, **sig})
    text = "\n".join(lines)
    assert "1 missed, 1 flagged, 3 with notes, 0 moved" in text
    assert "missed 2026-12-02 HYROX technique: Gym closed" in text
    assert "flagged 2026-12-01 Easy run: Calf pain" in text
    assert "note 2026-11-30 Legs + abs: Right knee OK. No pain." in text
    assert gate.app_report_lines({"ok": False, "message": "down"}) == ["- HYROX app logs: FAILED - down"]


# --- health gate: only a reported pain blocks; negations and injury history do not ------------


@pytest.mark.parametrize("text", [
    "Right knee feeling OK. No pain.",
    "Could go heavier as long as i feel no pain",
    "Ran without pain today",
    "Pain-free all week",
    "pain free after the warm-up",
    "No real pain, just tired",
    "Aucune douleur",
])
def test_negated_pain_is_not_a_health_hit(text):
    assert gate.health_hits(text) == []


@pytest.mark.parametrize("text, word", [
    ("Knee pain on the stairs", "pain"),
    ("No pain at rest but sharp pain on the descent", "pain"),
    ("Pain returned after the long run", "pain"),
    ("Not great: calf sore", "sore"),
])
def test_reported_pain_is_a_health_hit(text, word):
    assert word in gate.health_hits(text)


def _memory(mtype, content, stamp="2026-12-01"):
    return {"id": "m1", "type": mtype, "content": content, "updated_at": stamp}


def test_injury_history_memory_alone_does_not_block(env):
    env["memories"] = [_memory("INJURY_HISTORY", "Right knee. Pain returned on a hilly post-half run.")]
    ctx = _precheck(env)
    assert not any("Health" in b for b in ctx["blockers"])
    assert ctx["health_flags"] == []


def test_recent_memory_note_reporting_pain_blocks(env):
    env["memories"] = [_memory("injury", "Calf pain since Sunday's long run")]
    ctx = _precheck(env)
    assert any("Health note (memory" in b and "pain" in b for b in ctx["blockers"])


def test_recent_memory_note_with_negated_pain_does_not_block(env):
    env["memories"] = [_memory("health", "Knee fine, no pain this week")]
    assert not any("Health" in b for b in _precheck(env)["blockers"])


def test_old_pain_note_does_not_block(env):
    env["memories"] = [_memory("health", "Calf pain", stamp="2026-11-20")]
    assert not any("Health" in b for b in _precheck(env)["blockers"])


def test_activity_note_reporting_pain_blocks_and_no_pain_does_not(env):
    env["activities"] = [{"id": "a1", "date": "2026-12-03", "description": "", "private_note": "Sharp knee pain at 5 km"}]
    assert any("Health note (activity" in b for b in _precheck(env)["blockers"])
    env["activities"] = [{"id": "a2", "date": "2026-12-03", "description": "", "private_note": "Felt good, no pain"}]
    assert not any("Health" in b for b in _precheck(env)["blockers"])


def test_flagged_pain_chips_block_even_without_a_note(env):
    """The Finish sheet's pain toggle + body areas count as a health word; 'Too hard' alone does not block."""
    pain = _sig("log_s_2", "2026-12-01", "Push", "done", "", flag=True, pid="s_2") | {"feel": "right", "pain_areas": ["knee"]}
    env["signals"] = _signals() | {"flagged": [pain], "notes": []}
    ctx = _precheck(env)
    assert any("Flagged for the coach" in b and "pain (knee)" in b for b in ctx["blockers"])


def test_flagged_too_hard_alone_does_not_block(env):
    hard = _sig("log_s_2", "2026-12-01", "Push", "done", "", flag=True, pid="s_2") | {"feel": "hard", "pain_areas": None}
    env["signals"] = _signals() | {"flagged": [hard], "notes": []}
    assert not any("Flagged" in b or "pain" in b for b in _precheck(env)["blockers"])


def _with_wellness(monkeypatch, result):
    inner = gate.run_cli

    def fake(args, timeout=900, env=None):
        if tuple(args[:2]) == ("wellness", "sync"):
            return result
        return inner(args, timeout=timeout, env=env)

    monkeypatch.setattr(gate, "run_cli", fake)


def test_precheck_wellness_failure_is_a_note_not_a_blocker(env, monkeypatch):
    _with_wellness(monkeypatch, {"rc": 1, "ok": False, "message": "Wellness sync failed (polar failed, intervals failed).", "data": None})
    ctx = _precheck(env)
    assert ctx["sync"]["wellness"]["ok"] is False
    assert not any("ellness" in b for b in ctx["blockers"])
    assert any(n.startswith("Wellness sync failed (not a blocker)") for n in ctx["notes"])


def test_precheck_wellness_partial_and_stale_are_notes(env, monkeypatch):
    data = {"sources": {"polar": {"ok": False, "message": "Polar rejected the token."}, "intervals": {"ok": True}},
            "warnings": ["Polar last synced 22 days ago; nights older than ~28 days drop out of Polar's API."]}
    _with_wellness(monkeypatch, {"rc": 0, "ok": True, "message": "Wellness synced", "data": data})
    ctx = _precheck(env)
    assert "Wellness source polar failed (not a blocker): Polar rejected the token." in ctx["notes"]
    assert any(n.startswith("Wellness: Polar last synced 22 days") for n in ctx["notes"])
    assert not any("ellness" in b for b in ctx["blockers"])


def test_precheck_wellness_odd_shapes_never_crash(env, monkeypatch):
    data = {"sources": {"polar": None}, "warnings": [None, "ok text"]}
    _with_wellness(monkeypatch, {"rc": 0, "ok": True, "message": "Wellness synced", "data": data})
    ctx = _precheck(env)
    assert not any("ellness" in b for b in ctx["blockers"])
    assert "Wellness: ok text" in ctx["notes"]


def test_precheck_wellness_wrong_container_types_never_crash(env, monkeypatch):
    data = {"sources": "oops", "warnings": "a string"}
    _with_wellness(monkeypatch, {"rc": 0, "ok": True, "message": "Wellness synced", "data": data})
    ctx = _precheck(env)
    assert not any("ellness" in b for b in ctx["blockers"])
    assert not any(n.startswith("Wellness") for n in ctx["notes"])
