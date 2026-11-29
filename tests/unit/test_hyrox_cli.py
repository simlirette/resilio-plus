"""HX2 — resilio hyrox CLI (profile, benchmarks, lookups, goal check, results, analysis)."""

import json
import shutil
from pathlib import Path

import pytest
from typer.testing import CliRunner

from resilio.cli import app

runner = CliRunner()
FIXTURES = Path(__file__).parent.parent / "fixtures" / "regression"

STATIONS = {
    "ski_erg": 270, "sled_push": 200, "sled_pull": 260, "burpee_broad_jump": 240,
    "row_erg": 280, "farmers_carry": 110, "sandbag_lunges": 250, "wall_balls": 400,
}
RUNS = [270, 285, 290, 288, 292, 286, 295, 310]


@pytest.fixture()
def repo(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    (tmp_path / "data" / "athlete").mkdir(parents=True)
    shutil.copy(FIXTURES / "profile.yaml", tmp_path / "data" / "athlete" / "profile.yaml")
    return tmp_path


def run(*args):
    res = runner.invoke(app, list(args))
    try:
        return res.exit_code, json.loads(res.stdout)
    except json.JSONDecodeError:
        pytest.fail(f"{args}: no JSON (exit {res.exit_code}): {res.output[:1500]}")


def _set_profile():
    return run("hyrox", "profile", "set", "--level", "open", "--sex", "men", "--archetype", "runner")


def test_profile_get_before_set_is_not_found(repo):
    code, out = run("hyrox", "profile", "get")
    assert code != 0 and out["ok"] is False
    assert "hyrox profile set" in json.dumps(out)


def test_profile_set_needs_level_and_sex(repo):
    code, out = run("hyrox", "profile", "set", "--archetype", "runner")
    assert code != 0 and out["error_type"] == "validation"


def test_profile_set_and_get(repo):
    code, out = _set_profile()
    assert code == 0, out
    code, out = run("hyrox", "profile", "get")
    assert code == 0
    assert out["data"]["level"] == "open" and out["data"]["archetype"] == "runner"
    # partial update keeps other fields
    run("hyrox", "profile", "set", "--double-days")
    _, out = run("hyrox", "profile", "get")
    assert out["data"]["double_days_possible"] is True and out["data"]["sex_category"] == "men"


def test_profile_set_has_no_equipment_flags():
    res = runner.invoke(app, ["hyrox", "profile", "set", "--help"])
    assert "sled" not in res.output.lower() and "equipment" not in res.output.lower()


def test_benchmarks(repo):
    _set_profile()
    code, out = run("hyrox", "benchmark", "add", "--test", "ski_1000m", "--date", "2030-01-08", "--time", "4:05",
                    "--damper", "6")
    assert code == 0, out
    assert out["data"]["seconds"] == 245
    code, out = run("hyrox", "benchmark", "add", "--test", "sled_push_50m", "--date", "2030-01-08", "--seconds", "70")
    assert code != 0 and "surface" in out["message"]
    run("hyrox", "benchmark", "add", "--test", "sled_push_50m", "--date", "2030-01-09", "--seconds", "70",
        "--surface", "gym turf", "--load-kg", "152")
    _, out = run("hyrox", "benchmark", "list")
    assert out["data"]["count"] == 2


def test_benchmark_needs_exactly_one_time(repo):
    _set_profile()
    code, out = run("hyrox", "benchmark", "add", "--test", "ski_1000m", "--date", "2030-01-08")
    assert code != 0 and "--seconds or --time" in out["message"]


def test_divisions_and_pace(repo):
    code, out = run("hyrox", "divisions", "--division", "men_pro")
    assert code == 0 and out["data"]["divisions"]["men_pro"]["sled_push_kg"] == 202
    code, out = run("hyrox", "divisions", "--division", "mixed")
    assert code != 0
    code, out = run("hyrox", "pace", "--division", "men_open", "--time", "1:15:00")
    assert code == 0 and out["data"]["avg_run_pace"] == "4:39/km" and out["data"]["tier"] == "D"


def _result_file(repo, **kw):
    payload = {"date": "2030-03-02", "venue": "Test Venue", "division": "men_open",
               "total_s": sum(RUNS) + sum(STATIONS.values()) + 330, "runs_s": RUNS,
               "stations_s": STATIONS, "roxzone_s": 330}
    payload.update(kw)
    f = repo / "result.json"
    f.write_text(json.dumps(payload), encoding="utf-8")
    return str(f)


def test_results_and_analysis(repo):
    _set_profile()
    code, out = run("hyrox", "result", "add", "--file", _result_file(repo))
    assert code == 0, out
    assert (repo / "data" / "hyrox" / "results" / "2030-03-02_test-venue.yaml").exists()
    code, out = run("hyrox", "result", "add", "--file", _result_file(repo))
    assert code != 0 and "already stored" in out["message"]
    _, out = run("hyrox", "result", "list")
    assert out["data"]["count"] == 1
    _, out = run("hyrox", "result", "show")
    assert out["data"]["venue"] == "Test Venue"
    code, out = run("hyrox", "analyze")
    assert code == 0 and out["data"]["limiter"]["limiter"] in {"stations", "engine", "balanced", "unknown"}
    assert "run_decay_pct" in out["data"]


def test_result_add_help_says_athlete_provided():
    res = runner.invoke(app, ["hyrox", "result", "add", "--help"])
    assert "athlete" in res.output.lower() and "never scrape" in res.output.lower()


def test_analyze_without_results(repo):
    code, out = run("hyrox", "analyze")
    assert code != 0 and out["error_type"] == "not_found"


def test_goal_check_uses_approved_vdot(repo):
    _set_profile()
    run("approvals", "approve-vdot", "--value", "45")
    code, out = run("hyrox", "goal-check", "--time", "1:15:00", "--division", "men_open")
    assert code == 0, out
    assert out["data"]["vdot"] == 45 and out["data"]["vdot_source"] == "approved_baseline"
    assert out["data"]["status"] in {"plausible", "needs_faster_running", "runs_not_limiting"}


def test_goal_check_without_time(repo):
    _set_profile()
    code, out = run("hyrox", "goal-check")
    assert code != 0 and "target time" in out["message"]


# ------------------------------------------------------------------ goal set --type hyrox (Task 2.6)


def test_goal_set_hyrox_saves_division_and_checks_goal(repo):
    _set_profile()
    run("approvals", "approve-vdot", "--value", "45")
    code, out = run("goal", "set", "--type", "hyrox", "--date", "2030-03-31", "--time", "01:15:00",
                    "--division", "men_open")
    assert code == 0, out
    assert out["data"]["goal"]["division"] == "men_open"
    assert out["data"]["hyrox_goal_check"]["status"] in {"plausible", "needs_faster_running", "runs_not_limiting"}
    import yaml

    saved = yaml.safe_load((repo / "data" / "athlete" / "profile.yaml").read_text(encoding="utf-8"))
    assert saved["goal"] == {"type": "hyrox", "target_date": "2030-03-31", "target_time": "01:15:00",
                             "division": "men_open"}


def test_goal_set_hyrox_division_defaults_to_profile(repo):
    _set_profile()
    code, out = run("goal", "set", "--type", "hyrox", "--date", "2030-03-31")
    assert code == 0, out
    assert out["data"]["goal"]["division"] == "men_open"
    assert out["data"]["hyrox_goal_check"] is None  # no target time -> nothing to check


def test_goal_set_hyrox_without_division_or_profile(repo):
    code, out = run("goal", "set", "--type", "hyrox", "--date", "2030-03-31")
    assert code != 0 and out["error_type"] == "validation" and "division" in out["message"]


def test_goal_set_hyrox_unknown_division(repo):
    _set_profile()
    code, out = run("goal", "set", "--type", "hyrox", "--date", "2030-03-31", "--division", "mixed_doubles")
    assert code != 0 and "unknown division" in out["message"]


def test_goal_set_division_only_for_hyrox(repo):
    code, out = run("goal", "set", "--type", "10k", "--date", "2030-03-31", "--division", "men_open")
    assert code != 0 and "--division" in out["message"]


def test_goal_set_10k_output_shape_unchanged(repo):
    code, out = run("goal", "set", "--type", "10k", "--date", "2030-03-31", "--time", "00:45:00")
    assert code == 0, out
    assert set(out["data"]) == {"goal", "validation", "warnings"}
    assert set(out["data"]["goal"]) == {"race_type", "target_date", "target_time"}


def test_goal_validate_hyrox_runs_goal_check(repo):
    _set_profile()
    run("approvals", "approve-vdot", "--value", "45")
    run("goal", "set", "--type", "hyrox", "--date", "2030-03-31", "--time", "01:15:00")
    code, out = run("goal", "validate")
    assert code == 0, out
    assert out["data"]["hyrox_goal_check"]["rule"] == "H13"
