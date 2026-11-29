"""R1 (HYROX spec 2026-11-28): no regression for a running + lifting athlete without HYROX.

The golden files in tests/fixtures/regression/golden/ were captured on the code *before* any
HYROX change. Every HX phase must leave these outputs identical. Never regenerate them inside a
HYROX phase: a diff here is a regression. Regenerate only for an intended, reviewed change with
RESILIO_UPDATE_GOLDEN=1.
"""

from __future__ import annotations

import json
import os
import shutil
from pathlib import Path

import pytest
from typer.testing import CliRunner

from resilio.cli import app

FIXTURES = Path(__file__).parent.parent / "fixtures" / "regression"
GOLDEN = FIXTURES / "golden"
UPDATE = os.environ.get("RESILIO_UPDATE_GOLDEN") == "1"

VOLATILE_KEYS = {
    "id", "created_at", "updated_at", "approved_at", "approved_file", "file", "path", "paths",
    "plan_path", "file_path", "saved_to", "timestamp", "generated_at", "review_path",
}
VOLATILE_SUFFIXES = ("_ts", "_at", "_timestamp")

runner = CliRunner()


def _scrub(obj):
    """Drop keys whose values depend on tmp paths, uuids or wall-clock time."""
    if isinstance(obj, dict):
        return {k: _scrub(v) for k, v in sorted(obj.items()) if k not in VOLATILE_KEYS and not k.endswith(VOLATILE_SUFFIXES)}
    if isinstance(obj, list):
        return [_scrub(v) for v in obj]
    if isinstance(obj, str) and ("\\" in obj or "/tmp" in obj or "pytest-" in obj):
        return "<path>"
    return obj


def _invoke(args: list[str]) -> dict:
    res = runner.invoke(app, args)
    try:
        payload = json.loads(res.stdout)
    except json.JSONDecodeError:  # pragma: no cover - surfaced in the assertion message
        pytest.fail(f"{args} did not print JSON (exit {res.exit_code}): {res.output[:2000]}")
    return {"exit_code": res.exit_code, "payload": _scrub(payload)}


def _check(name: str, actual) -> None:
    path = GOLDEN / f"{name}.json"
    text = json.dumps(actual, indent=2, sort_keys=True, ensure_ascii=False, default=str) + "\n"
    if UPDATE:
        GOLDEN.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8", newline="\n")
        return
    assert path.exists(), f"missing golden file {path}; capture it on the pre-HYROX code"
    expected = path.read_text(encoding="utf-8").replace("\r\n", "\n")  # git autocrlf on Windows
    assert text == expected, f"R1 regression in {name}: output differs from {path.name}"


@pytest.fixture()
def athlete_repo(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    athlete = tmp_path / "data" / "athlete"
    athlete.mkdir(parents=True)
    shutil.copy(FIXTURES / "profile.yaml", athlete / "profile.yaml")
    for name in ("macro_template.json", "lifting_blocks.json", "week1.json"):
        shutil.copy(FIXTURES / name, tmp_path / name)
    return tmp_path


def test_running_lifting_pipeline_unchanged(athlete_repo):
    repo = athlete_repo
    _check("init", _invoke(["init"]))
    _check("profile_get", _invoke(["profile", "get"]))
    _check("approve_vdot", _invoke(["approvals", "approve-vdot", "--value", "45"]))
    _check("create_macro", _invoke([
        "plan", "create-macro", "--goal-type", "10k", "--race-date", "2030-03-03",
        "--target-time", "0:45:00", "--total-weeks", "8", "--start-date", "2030-01-07",
        "--current-ctl", "32", "--baseline-vdot", "45",
        "--macro-template-json", str(repo / "macro_template.json"),
    ]))
    _check("lift_blocks_set", _invoke(["lift", "blocks", "set", "--file", str(repo / "lifting_blocks.json")]))
    _check("validate_week", _invoke(["plan", "validate-week", "--file", str(repo / "week1.json")]))
    _invoke(["approvals", "approve-week", "--week", "1", "--file", str(repo / "week1.json")])
    _check("populate", _invoke(["plan", "populate", "--from-json", str(repo / "week1.json")]))
    _check("plan_week", _invoke(["plan", "week", "--week", "1"]))
    _check("plan_show", _invoke(["plan", "show"]))
    _check("calendar_events", _calendar_events())
    _check("profile_yaml_after_write", _profile_yaml_after_write(repo))


def _calendar_events() -> list:
    """Calendar events for the populated week, built offline (no config, no auth, no network)."""
    from resilio.api.plan import get_current_plan
    from resilio.core.calendar_sync import build_run_event, build_strength_event
    from resilio.schemas.config import GoogleCalendarSettings

    settings = GoogleCalendarSettings()
    plan = get_current_plan()
    assert not hasattr(plan, "error_type"), plan
    week = next(w for w in plan.weeks if w.week_number == 1)
    events = [build_run_event(w, week, settings) for w in week.workouts]
    events += [build_strength_event(s, settings) for s in week.strength_sessions]
    return _scrub(events)


def _profile_yaml_after_write(repo: Path) -> dict:
    """A profile write (here: profile set) must not add keys for athletes without HYROX."""
    import yaml

    _invoke(["profile", "set", "--name", "Regression Athlete"])
    data = yaml.safe_load((repo / "data" / "athlete" / "profile.yaml").read_text(encoding="utf-8"))
    return {"top_level_keys": sorted(data)}


def test_activity_normalization_and_load_unchanged():
    from resilio.core.load import compute_load
    from resilio.core.normalization import normalize_activity
    from resilio.schemas.activity import RawActivity

    raws = json.loads((FIXTURES / "activities.json").read_text(encoding="utf-8"))
    rows = []
    for raw in raws:
        act = normalize_activity(RawActivity(**raw))
        load = compute_load(act, estimated_rpe=raw["perceived_exertion"])
        rows.append({
            "id": raw["id"],
            "sport_type": getattr(act.sport_type, "value", act.sport_type),
            "systemic_multiplier": load.systemic_multiplier,
            "lower_body_multiplier": load.lower_body_multiplier,
            "systemic_load_au": load.systemic_load_au,
            "lower_body_load_au": load.lower_body_load_au,
            "session_type": getattr(load.session_type, "value", load.session_type),
        })
    # "id" is volatile elsewhere, so keep it under another key here.
    _check("activity_loads", [{**{k: v for k, v in r.items() if k != "id"}, "activity": r["id"]} for r in rows])
