"""Which checks stop a week and which only warn: runs vs the plan, approvals, "do it anyway", saved = approved."""

from __future__ import annotations

import copy
import json
import shutil
from datetime import date, timedelta
from pathlib import Path

import pytest
import yaml
from typer.testing import CliRunner

from resilio.cli import app
from resilio.core.week_checks import RunFacts, check_runs, same_sessions, stop_id

runner = CliRunner()
FIXTURES = Path(__file__).parent.parent / "fixtures" / "regression"
MONDAY = date(2030, 1, 7)


def run(day, km=7.0, kind="easy", rpe=4, pace="6:00-6:30", **extra):
    return {"date": (MONDAY + timedelta(days=day)).isoformat(), "day_of_week": day, "workout_type": kind,
            "distance_km": km, "target_rpe": rpe, "pace_range": pace, **extra}


def hard(day, kind="tempo", km=6.0):
    return run(day, km, kind, 8, "5:00-5:10")


def wk(*workouts):
    return {"week_number": 2, "start_date": MONDAY.isoformat(), "end_date": (MONDAY + timedelta(days=6)).isoformat(),
            "target_volume_km": sum(w["distance_km"] for w in workouts), "workouts": list(workouts)}


def facts(**kw):
    # VDOT 45: easy 5:34-5:59, marathon 4:50-5:02 per km
    return RunFacts(**{"plan_km": 24.0, "max_hard_runs": 2, "vdot": 45.0, "longest_recent_km": 12.0,
                       "recent_week_km": 24.0, **kw})


def has(items, text):
    return any(text in x for x in items)


# ------------------------------------------------------------------ km vs the plan


@pytest.mark.parametrize("km, level", [
    (66.0, "stop"),    # the audit's example
    (27.5, "stop"),    # +14.6 %, 3.5 km
    (27.0, "warn"),    # +12.5 % but exactly 3 km
    (25.5, "warn"),    # +6 %
    (24.3, None),
    (21.0, "warn"),    # -12.5 %
    (22.0, None),      # -8 %
])
def test_km_against_the_plan(km, level):
    stops, warns = check_runs(wk(run(1, km)), facts(longest_recent_km=100.0, recent_week_km=100.0))
    assert has(stops, "km") is (level == "stop"), stops
    assert has(warns, "the plan's week") is (level == "warn"), warns


def test_small_overshoot_on_a_big_week_only_warns_below_ten_percent():
    stops, warns = check_runs(wk(run(1, 65.0)), facts(plan_km=60.0, longest_recent_km=100.0, recent_week_km=60.0))
    assert not stops and has(warns, "the plan's week")


# ------------------------------------------------------------------ hard runs


def test_more_hard_runs_than_the_plan_allows_stops():
    week = wk(hard(0), hard(2), run(4))
    assert has(check_runs(week, facts(max_hard_runs=1))[0], "hard runs")
    assert not check_runs(week, facts(max_hard_runs=2))[0]


def test_strides_and_long_run_are_not_extra_hard_runs():
    week = wk(run(1, kind="strides", rpe=5), hard(3), run(5, 10, "long_run", 5))
    assert not check_runs(week, facts(max_hard_runs=1))[0]


def test_the_goal_race_is_not_an_extra_hard_run():
    week = wk(run(1), run(6, 10, "race", 10))
    assert not check_runs(week, facts(max_hard_runs=0, race_date=date(2030, 1, 13)))[0]
    assert check_runs(week, facts(max_hard_runs=0))[0]


def test_hard_days_in_a_row():
    two = check_runs(wk(hard(1), hard(2)), facts())
    three = check_runs(wk(hard(1), hard(2), hard(3)), facts(max_hard_runs=3))
    assert not has(two[0], "in a row") and has(two[1], "in a row")
    assert has(three[0], "in a row") and not has(three[1], "in a row")


def test_hard_days_count_across_the_week_line():
    before = [date(2030, 1, 5), date(2030, 1, 6)]
    assert has(check_runs(wk(hard(0)), facts(hard_days_before=before))[0], "in a row")


# ------------------------------------------------------------------ easy pace


@pytest.mark.parametrize("pace, level", [
    ("4:00-4:30", "stop"), ("5:00-5:30", "stop"), ("5:20-5:50", "warn"), ("5:34-6:00", None), ("6:30-7:00", None)])
def test_easy_run_pace(pace, level):
    stops, warns = check_runs(wk(run(1, pace=pace)), facts())
    assert has(stops, "easy run") is (level == "stop")
    assert has(warns, "easy run") is (level == "warn")


def test_easy_pace_from_the_split_fields_and_not_for_other_runs():
    split = run(1, pace=None, pace_range_min_km="4:00", pace_range_max_km="4:20")
    assert has(check_runs(wk(split), facts())[0], "easy run")
    assert not check_runs(wk(run(1, 10, "long_run", 5, "4:55-5:10")), facts())[0]
    assert not check_runs(wk(run(1, pace="4:00-4:30")), facts(vdot=None))[0]


# ------------------------------------------------------------------ days


def test_run_on_a_day_off_stops_and_a_rest_entry_does_not():
    assert has(check_runs(wk(run(1)), facts(days_off=["tuesday"]))[0], "Tuesday")
    assert not check_runs(wk(run(1, 0, "rest", 1, None)), facts(days_off=["tuesday"], plan_km=0.0))[0]


def test_two_runs_on_one_date_stop():
    assert has(check_runs(wk(run(1), run(1)), facts())[0], "2030-01-08")


# ------------------------------------------------------------------ one run too long, step up, load, recovery


def test_single_run_more_than_ten_percent_longer_than_the_last_30_days():
    assert has(check_runs(wk(run(5, 12.0, "long_run", 5)), facts(longest_recent_km=10.0))[1], "longest run")
    assert not has(check_runs(wk(run(5, 11.0, "long_run", 5)), facts(longest_recent_km=10.0))[1], "longest run")
    assert has(check_runs(wk(run(5, 12.0)), facts(longest_recent_km=10.0))[1], "longest run")  # any run


def test_no_warning_for_the_share_of_the_week():
    stops, warns = check_runs(wk(run(1, 6), run(3, 6), run(5, 12, "long_run", 5)), facts())
    assert not stops and not warns


def test_no_run_in_30_days_is_said():
    assert has(check_runs(wk(run(5, 8)), facts(longest_recent_km=0.0))[1], "30 days")


def test_run_above_two_hours_thirty_warns():
    week = wk(run(5, 24, "long_run", 5, "6:30-6:40"))
    stops, warns = check_runs(week, facts(longest_recent_km=24.0))
    assert not stops and has(warns, "2 h 30")


def test_big_step_up_from_the_km_really_run_warns():
    assert has(check_runs(wk(run(1, 12), run(3, 12)), facts(recent_week_km=10.0))[1], "really ran")
    assert not has(check_runs(wk(run(1, 12), run(3, 12)), facts(recent_week_km=20.0))[1], "really ran")


def test_load_jump_and_low_recovery_warn_and_never_stop():
    stops, warns = check_runs(wk(run(1, 12), run(3, 12)), facts(acwr=2.4, readiness=12))
    assert not stops and has(warns, "ACWR") and has(warns, "eadiness")


def test_hyrox_sessions_missed_last_week_warn():
    stops, warns = check_runs(wk(run(1, 12), run(3, 12)), facts(missed_hyrox=["2030-01-02 Sled brick"]))
    assert not stops and has(warns, "2030-01-02 Sled brick")


# ------------------------------------------------------------------ the CLI: approve, save


def cli(*args):
    res = runner.invoke(app, [str(a) for a in args])
    try:
        return res.exit_code, json.loads(res.stdout)
    except json.JSONDecodeError:
        pytest.fail(f"{args}: no JSON (exit {res.exit_code}): {res.output[:1500]} {res.exception!r}")


@pytest.fixture()
def repo(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    (tmp_path / "data" / "athlete").mkdir(parents=True)
    shutil.copy(FIXTURES / "profile.yaml", tmp_path / "data" / "athlete" / "profile.yaml")
    cli("init")
    cli("approvals", "approve-vdot", "--value", "45")
    code, out = cli("plan", "create-macro", "--goal-type", "10k", "--race-date", "2030-03-03", "--target-time", "0:45:00",
                    "--total-weeks", 8, "--start-date", "2030-01-07", "--current-ctl", 32, "--baseline-vdot", 45,
                    "--macro-template-json", FIXTURES / "macro_template.json")
    assert code == 0, out
    return tmp_path


def doc():
    return json.loads((FIXTURES / "week1.json").read_text(encoding="utf-8"))


def write(repo, payload, name="w1.json"):
    f = repo / name
    f.write_text(json.dumps(payload), encoding="utf-8")
    return f


def approve(f, *extra):
    code, out = cli("approvals", "approve-week", "--week", 1, "--file", f, *extra)
    return code, out


def save(f, *extra):
    return cli("plan", "populate", "--from-json", f, *extra)


def saved_week(repo):
    plan = yaml.safe_load((repo / "data" / "plans" / "current_plan.yaml").read_text(encoding="utf-8"))
    return plan["weeks"][0]


BRICK = {"date": "2030-01-11", "day_of_week": 4, "kind": "brick", "title": "Brick", "duration_minutes": 40,
         "target_rpe": 6, "segments": [{"segment_type": "station", "station": "sled_push", "distance_m": 50}]}


def test_a_file_changed_after_approval_is_not_saved(repo):
    f = write(repo, doc())
    approve(f)
    changed = doc()
    changed["weeks"][0]["workouts"][0]["notes"] = "something else"
    write(repo, changed)
    code, out = save(f)
    assert code != 0 and "changed after" in out["message"]
    assert not saved_week(repo)["workouts"]


def test_an_approval_works_once(repo):
    f = write(repo, doc())
    approve(f)
    assert save(f)[0] == 0
    code, out = save(f)
    assert code != 0 and "already used" in out["message"]
    approve(f)
    assert save(f)[0] == 0


def test_an_old_approval_without_a_fingerprint_is_refused(repo):
    f = write(repo, doc())
    approve(f)
    path = repo / "data" / "state" / "approvals.json"
    state = json.loads(path.read_text(encoding="utf-8"))
    state["weekly_approval"].pop("file_sha256")
    path.write_text(json.dumps(state), encoding="utf-8")
    code, out = save(f)
    assert code != 0 and "pprove" in out["message"]


def test_a_failed_save_keeps_the_approval(repo, monkeypatch):
    from resilio.api.plan import PlanError
    from resilio.cli.commands import plan as commands

    f = write(repo, doc())
    approve(f)
    with monkeypatch.context() as m:
        m.setattr(commands, "populate_plan_workouts", lambda *_a, **_k: PlanError("unknown", "disk full"))
        assert save(f)[0] != 0
    assert save(f)[0] == 0


def too_much():
    d = doc()
    w = d["weeks"][0]
    for run_ in w["workouts"]:
        run_["distance_km"] += 2
    w["target_volume_km"] += 6
    return d


def test_populate_runs_the_checks_without_the_validate_flag(repo):
    f = write(repo, too_much())
    approve(f)
    code, out = save(f)
    assert code != 0 and has(out["data"]["errors"], "km")
    assert not saved_week(repo)["workouts"]


def test_do_it_anyway_needs_the_point_and_a_reason_and_is_written_down(repo):
    f = write(repo, too_much())
    code, out = cli("plan", "validate-week", "--file", f)
    assert code == 1
    (stop,) = out["data"]["stops"]
    assert stop["id"] == stop_id(stop["message"])

    assert approve(f, "--anyway", stop["id"])[0] != 0                 # no reason
    assert approve(f, "--anyway", f"{stop['id']}=  ")[0] != 0         # empty reason
    assert approve(f, "--anyway", "abcdef=because")[0] != 0            # unknown point
    code, out = approve(f, "--anyway", f"{stop['id']}=Training camp, two free days")
    assert code == 0, out

    code, out = cli("plan", "validate-week", "--file", f)             # the apply step checks once more
    assert code == 0 and has(out["data"]["warnings"], "Training camp")
    code, out = save(f, "--validate")
    assert code == 0, out
    kept = saved_week(repo)["done_anyway"]
    assert kept == out["data"]["done_anyway"] == [{"stop": stop["message"], "reason": "Training camp, two free days"}]


def test_do_it_anyway_covers_only_its_own_point(repo):
    d = too_much()
    f = write(repo, d)
    sid = cli("plan", "validate-week", "--file", f)[1]["data"]["stops"][0]["id"]
    d["weeks"][0]["workouts"][0]["pace_range"] = "4:00-4:10"
    f = write(repo, d)
    assert approve(f, "--anyway", f"{sid}=camp")[0] == 0
    code, out = save(f)
    assert code != 0 and has(out["data"]["errors"], "easy run") and not has(out["data"]["errors"], "km above")


def test_do_it_anyway_is_refused_for_the_automated_run_and_for_a_broken_file(repo):
    f = write(repo, too_much())
    sid = cli("plan", "validate-week", "--file", f)[1]["data"]["stops"][0]["id"]
    code, out = approve(f, "--anyway", f"{sid}=camp", "--note", "standing approval – automated run")
    assert code != 0 and "chat" in out["message"]
    broken = doc()
    broken["weeks"][0]["workouts"][0]["day_of_week"] = 3
    code, out = cli("plan", "validate-week", "--file", write(repo, broken))
    assert code == 1 and has(out["data"]["errors"], "Tuesday") and not out["data"].get("stops")


def test_silent_file_keeps_the_saved_gym_and_hyrox_sessions_and_says_so(repo):
    cli("hyrox", "profile", "set", "--level", "open", "--sex", "men")
    d = doc()
    d["weeks"][0].update(hyrox_sessions=[BRICK], target_systemic_load_au=400.0)
    f = write(repo, d)
    approve(f)
    code, out = save(f)
    assert code == 0, out
    runs_only = copy.deepcopy(d)
    del runs_only["weeks"][0]["strength_sessions"], runs_only["weeks"][0]["hyrox_sessions"]
    f = write(repo, runs_only)
    code, out = cli("plan", "validate-week", "--file", f)
    assert code == 0 and has(out["data"]["warnings"], "nothing about gym")
    assert has(out["data"]["warnings"], "nothing about HYROX")
    approve(f)
    assert save(f)[0] == 0
    week = saved_week(repo)
    assert len(week["strength_sessions"]) == len(d["weeks"][0]["strength_sessions"]) and len(week["hyrox_sessions"]) == 1


def test_an_empty_list_removes_the_sessions(repo):
    cli("hyrox", "profile", "set", "--level", "open", "--sex", "men")
    d = doc()
    d["weeks"][0].update(hyrox_sessions=[BRICK], target_systemic_load_au=400.0)
    f = write(repo, d)
    approve(f)
    assert save(f)[0] == 0 and saved_week(repo)["hyrox_sessions"]
    d["weeks"][0].update(strength_sessions=[], hyrox_sessions=[])
    f = write(repo, d)
    approve(f)
    assert save(f)[0] == 0
    week = saved_week(repo)
    assert not week["strength_sessions"] and not week.get("hyrox_sessions")


def test_the_plan_limits_do_not_creep_with_each_save(repo):
    d = doc()
    for step in (2, 2):  # 24 -> 26 -> 28 km: each step is small, the second is +17 % on the plan's week
        d["weeks"][0]["workouts"][2]["distance_km"] += step
        d["weeks"][0]["target_volume_km"] += step
        d["weeks"][0]["workout_structure_hints"] = {
            "quality": {"max_sessions": 3, "types": ["tempo"]}, "long_run": {"emphasis": "steady", "pct_range": [25, 35]},
            "intensity_balance": {"low_intensity_pct": 0.8}}
        f = write(repo, d)
        approve(f)
        code, out = save(f)
    assert code != 0 and has(out["data"]["errors"], "24")
    assert saved_week(repo)["workout_structure_hints"]["quality"]["max_sessions"] == 1


@pytest.mark.parametrize("target", ["resilio.core.hyrox.prescription.validate_hyrox_week",
                                    "resilio.api.lifting.validate_week_lifting",
                                    "resilio.core.week_checks.check_runs"])
def test_a_crashed_check_stops_the_week(repo, monkeypatch, target):
    def boom(*_a, **_k):
        raise RuntimeError("boom")

    monkeypatch.setattr(target, boom)
    d = doc()
    d["weeks"][0].update(hyrox_sessions=[BRICK], target_systemic_load_au=400.0)
    code, out = cli("plan", "validate-week", "--file", write(repo, d))
    assert code == 1 and has(out["data"]["errors"], "boom")


def test_update_from_cannot_save_sessions_without_approval(repo):
    f = write(repo, doc())
    code, out = cli("plan", "update-from", "--week", 1, "--from-json", f)
    assert code != 0 and "approve-week" in json.dumps(out)
    assert not saved_week(repo)["workouts"]


# ------------------------------------------------------------------ saved = approved


def test_same_sessions_finds_a_changed_added_or_removed_session():
    approved = {"workouts": [run(1)], "strength_sessions": [{"date": "2030-01-07", "title": "Upper", "exercises": [
        {"title": "Bench", "sets": 3}]}], "hyrox_sessions": []}
    saved = copy.deepcopy(approved)
    saved["workouts"][0].update(hr_range_low=120, id="w_1")
    assert same_sessions(approved, saved) == []
    saved["strength_sessions"][0]["exercises"][0]["sets"] = 5
    assert has(same_sessions(approved, saved), "gym")
    assert has(same_sessions(approved, {**approved, "strength_sessions": []}), "gym")
    assert has(same_sessions(approved, {**approved, "hyrox_sessions": [BRICK]}), "HYROX")
    assert same_sessions({"workouts": [run(1)]}, approved) == []  # silent about the rest: kept on purpose
