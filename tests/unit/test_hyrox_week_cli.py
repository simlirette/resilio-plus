"""HX3 — HYROX in the combined week: validate-week, fill/estimate, blocks, calendar, week view, adherence, D2."""

import json
import shutil
from datetime import date
from pathlib import Path
from types import SimpleNamespace

import pytest
from typer.testing import CliRunner

from resilio.cli import app

runner = CliRunner()
FIXTURES = Path(__file__).parent.parent / "fixtures" / "regression"
START = "2030-01-07"  # Monday


def run(*args):
    res = runner.invoke(app, list(args))
    try:
        return res.exit_code, json.loads(res.stdout)
    except json.JSONDecodeError:
        pytest.fail(f"{args}: no JSON (exit {res.exit_code}): {res.output[:1500]}")


def _week(hyrox_sessions, target=260.0):
    week = json.loads((FIXTURES / "week1.json").read_text(encoding="utf-8"))["weeks"][0]
    week["target_systemic_load_au"] = target
    week["hyrox_sessions"] = hyrox_sessions
    return {"weeks": [week]}


BRICK = {"date": "2030-01-08", "day_of_week": 1, "kind": "brick", "title": "Sled brick", "time_of_day": "07:00",
         "duration_minutes": 50, "target_rpe": 6, "rounds": 3, "rest_between_rounds_seconds": 120,
         "segments": [{"segment_type": "run", "distance_m": 1000, "pace_source": "goal_bracket"},
                      {"segment_type": "station", "station": "sled_push", "distance_m": 50}]}


@pytest.fixture()
def repo(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    (tmp_path / "data" / "athlete").mkdir(parents=True)
    shutil.copy(FIXTURES / "profile.yaml", tmp_path / "data" / "athlete" / "profile.yaml")
    run("init")
    assert run("hyrox", "profile", "set", "--level", "open", "--sex", "men", "--archetype", "runner")[0] == 0
    assert run("goal", "set", "--type", "hyrox", "--date", "2030-03-31", "--time", "01:15:00")[0] == 0
    run("approvals", "approve-vdot", "--value", "45")
    tpl = json.loads((FIXTURES / "macro_template.json").read_text(encoding="utf-8"))
    tpl.update({"total_weeks": 12,
                "weekly_volumes_km": [24, 26, 28, 22, 29, 31, 26, 32, 33, 27, 22, 16],
                "target_systemic_load_au": [260.0] * 12,
                "workout_structure_hints": (tpl["workout_structure_hints"] * 2)[:12]})
    (tmp_path / "macro.json").write_text(json.dumps(tpl), encoding="utf-8")
    code, out = run("plan", "create-macro", "--goal-type", "hyrox", "--race-date", "2030-03-31",
                    "--target-time", "1:15:00", "--total-weeks", "12", "--start-date", START,
                    "--current-ctl", "32", "--baseline-vdot", "45", "--macro-template-json", str(tmp_path / "macro.json"))
    assert code == 0, out
    return tmp_path


def _write(repo, doc, name="week1.json"):
    f = repo / name
    f.write_text(json.dumps(doc), encoding="utf-8")
    return str(f)


def test_fill_then_validate_week(repo):
    f = _write(repo, _week([BRICK]))
    code, out = run("hyrox", "fill-targets", "--file", f)
    assert code == 0 and out["data"]["filled"] >= 2, out
    seg = json.loads(Path(f).read_text(encoding="utf-8"))["weeks"][0]["hyrox_sessions"][0]["segments"]
    assert seg[1]["load_kg"] == 152.0 and seg[0]["pace_s_per_km"] == 279
    code, out = run("plan", "validate-week", "--file", f)
    assert code == 0, out
    load = out["data"]["week_planned_load"]
    assert load["hyrox"]["systemic_au"] > 0 and load["strength"]["systemic_au"] > 0 and load["runs"]["systemic_au"] > 0
    assert out["data"]["hyrox"]["station_sets"]["quads"] == 3.0
    assert out["data"]["lifting_planned_volume"].get("quads", 0) >= 3.0  # D2: station sets join lifting volume


def test_validate_week_zero_target_fails(repo):
    f = _write(repo, _week([BRICK], target=0.0))
    code, out = run("plan", "validate-week", "--file", f)
    assert code == 1 and any("target_systemic_load_au is 0" in e for e in out["data"]["errors"])
    assert "week_planned_load" in out["data"]


def test_estimate_load_cli(repo):
    code, out = run("hyrox", "estimate-load", "--kind", "half_sim", "--minutes", "45", "--rpe", "8")
    assert code == 0 and out["data"]["sport_type"] == "hyrox_sim" and out["data"]["systemic_au"] > 0
    code, out = run("hyrox", "estimate-load", "--file", _write(repo, _week([BRICK])))
    assert code == 0 and out["data"]["weeks"][0]["week_planned_load"]["total"]["systemic_au"] > 0
    assert run("hyrox", "estimate-load")[0] != 0


def _blocks():
    return [
        {"start_week": 1, "end_week": 3, "focus": "foundation", "hyrox_sessions_per_week": 1,
         "allowed_kinds": ["technique", "brick"]},
        {"start_week": 4, "end_week": 7, "focus": "specific_build", "hyrox_sessions_per_week": 2,
         "allowed_kinds": ["brick", "station_capacity"]},
        {"start_week": 8, "end_week": 10, "focus": "race_specificity", "hyrox_sessions_per_week": 2,
         "allowed_kinds": ["half_sim", "brick"], "full_sim_week": 9},
        {"start_week": 11, "end_week": 12, "focus": "taper", "hyrox_sessions_per_week": 1,
         "allowed_kinds": ["technique"]},
    ]


def test_blocks_set_get(repo):
    f = repo / "blocks.json"
    f.write_text(json.dumps(_blocks()), encoding="utf-8")
    code, out = run("hyrox", "blocks", "set", "--file", str(f))
    assert code == 0, out
    _, out = run("hyrox", "blocks", "get")
    assert len(out["data"]["blocks"]) == 4
    bad = _blocks()[:3]
    f.write_text(json.dumps(bad), encoding="utf-8")
    code, out = run("hyrox", "blocks", "set", "--file", str(f))
    assert code != 0 and "H18" in out["message"]


def test_populate_week_view_calendar_and_adherence(repo, monkeypatch):
    f = _write(repo, _week([BRICK]))
    run("hyrox", "fill-targets", "--file", f)
    run("approvals", "approve-week", "--week", "1", "--file", f)
    code, out = run("plan", "populate", "--from-json", f)
    assert code == 0, out
    _, out = run("plan", "week", "--week", "1")
    assert json.dumps(out).count("hyrox_sessions") >= 1  # one week JSON: runs + strength + HYROX

    from resilio.api import hyrox as api
    from resilio.api.plan import get_current_plan
    from resilio.core.calendar_sync import build_hyrox_event
    from resilio.schemas.config import GoogleCalendarSettings

    view = api.week_hyrox_sessions(date(2030, 1, 7))
    assert view and "Sled push 50 m @ 152 kg" in view[0]["description"]

    week = next(w for w in get_current_plan().weeks if w.week_number == 1)
    ev = build_hyrox_event(week.hyrox_sessions[0], GoogleCalendarSettings(), division="men_open")
    assert ev["summary"] == "🏁 HYROX · Sled brick"
    assert "1 km @ 4:39/km → Sled push 50 m @ 152 kg" in ev["description"]
    assert ev["extendedProperties"]["private"]["resilio_uid"] == "resilio-2030-01-08-hyrox-brick-w1"

    monkeypatch.setattr(api, "_week_activities", lambda start, end: [
        {"id": "a1", "date": date(2030, 1, 8), "sport_type": "hyrox_sim", "name": "HYROX brick",
         "duration_minutes": 52, "rpe": 7}])
    code, out = run("hyrox", "adherence", "--week", "1")
    assert code == 0 and out["data"]["matched"] == 1 and out["data"]["sessions"][0]["match"] == "exact"

    # D2: completed station work counts once even when the same sled push is also logged in Hevy
    hevy = [SimpleNamespace(local_date=date(2030, 1, 8), exercises=[
        SimpleNamespace(title="Sled Push", sets=[SimpleNamespace(is_working=True)])])]
    done = api.completed_station_sets(date(2030, 1, 7), hevy)
    assert done["sets"] == {} and done["deduplicated_with_hevy"] == ["2030-01-08 sled_push"]
    done = api.completed_station_sets(date(2030, 1, 7), [])
    assert done["sets"]["quads"] == 3.0


def test_non_hyrox_week_view_has_no_hyrox_key(tmp_path, monkeypatch):
    from resilio.api import hyrox as api

    monkeypatch.setattr(api, "_plan_or_none", lambda: None)
    assert api.week_hyrox_sessions(date(2030, 1, 7)) == []
    assert api.completed_station_sets(date(2030, 1, 7), []) == {}
