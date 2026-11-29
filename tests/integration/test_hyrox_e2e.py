"""HX5 — end-to-end HYROX flow for a fixture athlete (spec HX5).

Men Open, Singles, runner archetype, race 12 weeks out, full HYROX equipment confirmed at intake (D5).
Runs in a tmp repo with a .git marker; no network, no Hevy, no Google.
"""

from __future__ import annotations

import json
import shutil
from datetime import date
from pathlib import Path

import pytest
from typer.testing import CliRunner

from resilio.cli import app

FIX = Path(__file__).parent.parent / "fixtures" / "hyrox"
START = date(2030, 1, 7)  # Monday, week 1
RACE = date(2030, 3, 31)  # Sunday of week 12
runner = CliRunner()


def cli(*args, ok: bool = True) -> dict:
    res = runner.invoke(app, [str(a) for a in args])
    try:
        out = json.loads(res.stdout)
    except json.JSONDecodeError:
        pytest.fail(f"{args}: no JSON (exit {res.exit_code}): {res.output[:2000]}")
    if ok:
        assert res.exit_code == 0, f"{args} failed: {json.dumps(out)[:2000]}"
    out["_exit"] = res.exit_code
    return out


@pytest.fixture()
def repo(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    (tmp_path / "data" / "athlete").mkdir(parents=True)
    shutil.copy(FIX / "profile.yaml", tmp_path / "data" / "athlete" / "profile.yaml")
    for name in ("macro_template.json", "hyrox_blocks.json", "lifting_blocks.json", "week1.json"):
        shutil.copy(FIX / name, tmp_path / name)
    assert START.weekday() == 0 and RACE.weekday() == 6 and (RACE - START).days == 12 * 7 - 1
    return tmp_path


def _persist_activities() -> None:
    from resilio.core.normalization import normalize_and_persist
    from resilio.core.repository import RepositoryIO
    from resilio.schemas.activity import RawActivity

    repo = RepositoryIO()
    for raw in json.loads((FIX / "activities.json").read_text(encoding="utf-8")):
        normalize_and_persist(RawActivity(**raw), repo)


def test_hyrox_athlete_end_to_end(repo, capsys):
    cli("init")

    # Intake: HYROX profile (no equipment fields: full equipment confirmed in conversation), VDOT, goal
    prof = cli("hyrox", "profile", "set", "--level", "open", "--sex", "men", "--format", "singles",
               "--archetype", "runner")["data"]
    assert prof["level"] == "open" and "equipment" not in prof
    cli("approvals", "approve-vdot", "--value", "45")
    goal = cli("goal", "set", "--type", "hyrox", "--date", RACE.isoformat(), "--time", "01:15:00")["data"]
    assert goal["goal"]["division"] == "men_open"
    assert goal["hyrox_goal_check"]["rule"] == "H13"
    assert goal["hyrox_goal_check"]["status"] in {"plausible", "needs_faster_running", "runs_not_limiting"}

    # Macro: 10K-like running model, HYROX blocks + lifting blocks on top
    macro = cli("plan", "create-macro", "--goal-type", "hyrox", "--race-date", RACE.isoformat(),
                "--target-time", "1:15:00", "--total-weeks", 12, "--start-date", START.isoformat(),
                "--current-ctl", 32, "--baseline-vdot", 45, "--macro-template-json", repo / "macro_template.json")
    assert macro["ok"]
    blocks = cli("hyrox", "blocks", "set", "--file", repo / "hyrox_blocks.json")["data"]
    assert len(blocks["blocks"]) == 4
    cli("lift", "blocks", "set", "--file", repo / "lifting_blocks.json")

    # Week 1: runs + strength + HYROX in one JSON
    week_file = repo / "week1.json"
    filled = cli("hyrox", "fill-targets", "--file", week_file)["data"]
    assert filled["filled"] >= 3
    segs = json.loads(week_file.read_text(encoding="utf-8"))["weeks"][0]["hyrox_sessions"]
    assert segs[0]["segments"][1]["load_kg"] == 152.0       # Men Open sled push, from divisions.json
    assert segs[0]["segments"][0]["pace_s_per_km"] == 279   # 1:15 men open bracket (4:39/km)
    assert segs[1]["segments"][0]["load_kg"] == 6.0          # wall ball

    est = cli("hyrox", "estimate-load", "--file", week_file)["data"]["weeks"][0]["week_planned_load"]
    assert est["total"]["systemic_au"] > 0 and est["hyrox"]["systemic_au"] > 0

    val = cli("plan", "validate-week", "--file", week_file)["data"]
    assert val["week_planned_load"]["total"]["systemic_au"] > 0
    assert val["week_planned_load"]["total"]["systemic_au"] <= 330.0   # target covers the whole week
    assert not any("H8" in x for x in val["warnings"])
    assert val["lifting_planned_volume"]["quads"] >= 3.0              # station sets in lifting volume (D2)
    assert val["hyrox"]["hyrox_run_km"] == 3.0

    # Approve + populate: one stored week with all three lists
    cli("approvals", "approve-week", "--week", 1, "--file", week_file)
    cli("plan", "populate", "--from-json", week_file)
    week = cli("plan", "week", "--week", 1)["data"]
    dumped = json.dumps(week)
    assert "hyrox_sessions" in dumped and "strength_sessions" in dumped and "workouts" in dumped

    # Calendar: one dry-run sync lists runs, gym and HYROX events
    from resilio.api.plan import get_current_plan
    from resilio.core.calendar_sync import PlanToCalendarSync, build_hyrox_event
    from resilio.schemas.config import GoogleCalendarSettings

    plan = get_current_plan()
    w1 = next(w for w in plan.weeks if w.week_number == 1)
    capsys.readouterr()
    PlanToCalendarSync(None, GoogleCalendarSettings(), repo / "state.json").sync([w1], dry_run=True)
    printed = capsys.readouterr().out
    n_events = len(w1.workouts) + len(w1.strength_sessions) + len(w1.hyrox_sessions)
    assert f"Desired events: {n_events}" in printed and "HYROX" in printed
    ev = build_hyrox_event(w1.hyrox_sessions[0], GoogleCalendarSettings(), division="men_open")
    assert "1 km @ 4:39/km → Sled push 50 m @ 152 kg" in ev["description"]

    # Execution: synced activities -> adherence, week view, completed station volume
    _persist_activities()
    adh = cli("hyrox", "adherence", "--week", 1)["data"]
    rows = {r["kind"]: r for r in adh["sessions"]}
    assert rows["brick"]["match"] == "exact" and rows["brick"]["activity_id"] == "e2e_brick"
    assert rows["technique"]["status"] in {"matched", "missing"}

    from resilio.api.hyrox import completed_station_sets, week_hyrox_sessions

    assert len(week_hyrox_sessions(START)) == 2
    assert completed_station_sets(START, [])["sets"]["quads"] >= 3.0

    # Dashboard reads the HYROX plan without error (HYROX fields are ignored there)
    from resilio.dashboard import read_model

    assert read_model.plan_page(date(2030, 1, 8)) is not None
    assert read_model.today_page(date(2030, 1, 8)) is not None


def test_station_without_equipment_flags_does_not_exist(repo):
    """D5: no equipment model; a sled session validates like any other station work."""
    cli("init")
    cli("hyrox", "profile", "set", "--level", "open", "--sex", "men")
    res = runner.invoke(app, ["hyrox", "profile", "set", "--no-sled-turf"])
    assert res.exit_code != 0
