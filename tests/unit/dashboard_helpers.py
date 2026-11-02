"""Synthetic athlete data for dashboard tests. Contains no real values."""
from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import pytest
import yaml

TODAY = date(2030, 1, 16)  # A Wednesday, in plan week 2.


def _write(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(yaml.safe_dump(data, sort_keys=False), encoding="utf-8")


def _activity(day: str, sport: str, name: str, km=None, minutes=30, hr=None, source="strava"):
    return {
        "id": f"{source}_{day}_{sport}",
        "source": source,
        "sport_type": sport,
        "name": name,
        "date": day,
        "distance_km": km,
        "duration_minutes": minutes,
        "average_hr": hr,
    }


def _week(number, start, end, phase, km, workouts=None, strength=None, recovery=False):
    return {
        "week_number": number,
        "phase": phase,
        "start_date": start,
        "end_date": end,
        "target_volume_km": km,
        "is_recovery_week": recovery,
        "workouts": workouts or [],
        "strength_sessions": strength or [],
    }


def _run(day, kind, km, key=False, intervals=None, warmup=0.0, cooldown=0.0):
    return {
        "date": day,
        "workout_type": kind,
        "distance_km": km,
        "target_rpe": 3,
        "pace_range": "6:00-6:30",
        "warmup_km": warmup,
        "cooldown_km": cooldown,
        "intervals": intervals,
        "key_workout": key,
    }


def _lift(day, kind):
    return {
        "date": day,
        "session_type": kind,
        "time_of_day": "18:00",
        "exercises": [
            {"title": "Warm Up", "sets": 1, "rep_range": None},
            {"title": "Goblet Squat", "sets": 2, "rep_range": [8, 10]},
        ],
    }


def write_athlete(root: Path) -> None:
    (root / ".git").mkdir(exist_ok=True)
    data = root / "data"
    _write(
        data / "athlete" / "profile.yaml",
        {
            "name": "Test",
            "goal": {"type": "10k", "target_date": "2030-03-24", "target_time": "00:50:00"},
            "personal_bests": {
                "5k": {"time": "26:00", "date": "2028-06-01", "vdot": 35.0},
                "half_marathon": {"time": "2:00:00", "date": "2030-01-05", "vdot": 35.0},
            },
            "vdot": 35.0,
        },
    )
    _write(
        data / "athlete" / "training_history.yaml",
        {"last_strava_sync_at": "2030-01-16T10:00:00+00:00"},
    )
    weeks = [
        _week(
            1, "2030-01-07", "2030-01-13", "base", 10.0,
            workouts=[_run("2030-01-08", "easy", 4.0), _run("2030-01-10", "long_run", 6.0, key=True)],
            strength=[_lift("2030-01-07", "upper")],
        ),
        _week(
            2, "2030-01-14", "2030-01-20", "base", 12.0,
            workouts=[
                _run(
                    "2030-01-17", "intervals", 5.5, key=True, warmup=1.5, cooldown=0.8,
                    intervals=[{
                        "duration_minutes": 4, "pace": "5:00-5:10", "type": "interval",
                        "recovery": "3 min easy jog (~130 bpm)", "repetitions": 3,
                    }],
                ),
                _run("2030-01-19", "easy", 3.0),
            ],
            strength=[_lift("2030-01-17", "legs")],
        ),
        _week(3, "2030-01-21", "2030-01-27", "build", 14.0, recovery=True),
    ]
    _write(
        data / "plans" / "current_plan.yaml",
        {
            "start_date": "2030-01-07",
            "end_date": "2030-03-24",
            "total_weeks": 3,
            "phases": [
                {"phase": "base", "start_week": 1, "end_week": 2},
                {"phase": "build", "start_week": 3, "end_week": 3},
            ],
            "weeks": weeks,
            "lifting_blocks": [
                {"start_week": 1, "end_week": 2, "focus": "hypertrophy", "weekly_sets": {"chest": 8, "back": 10}},
                {"start_week": 3, "end_week": 3, "focus": "deload", "weekly_sets": {"chest": 4}},
            ],
            "current_vdot": 35.0,
        },
    )
    for name, activity in {
        "2030-01/2030-01-08_run_0900": _activity("2030-01-08", "run", "Morning Run", 4.2, 26, 140.0),
        "2030-01/2030-01-07_strength_1800": _activity("2030-01-07", "strength", "Resilio · Upper A (optional)", None, 60),
        "2030-01/2030-01-12_strength_1800": _activity("2030-01-12", "strength", "Resilio · Thu · Arms (optional)", None, 30),
    }.items():
        _write(data / "activities" / f"{name}.yaml", activity)
    for day, ctl, atl, tsb in (("2030-01-09", 12.0, 14.0, -2.0), ("2030-01-16", 10.0, 8.0, 2.0)):
        _write(
            data / "metrics" / "daily" / f"{day}.yaml",
            {
                "date": day,
                "daily_load": {"systemic_load_au": 50.0},
                "ctl_atl": {"ctl": ctl, "atl": atl, "tsb": tsb, "ctl_change_7d": -2.0},
                "acwr": {"acwr": 0.9},
                "readiness": {"score": 60, "data_coverage": "objective_only"},
            },
        )
    _write(
        data / "lifting" / "sync_state.yaml",
        {"last_sync_at": "2030-01-16T10:00:00", "workout_count": 1},
    )
    _write(
        data / "lifting" / "exercise_templates.yaml",
        [
            {"id": "A1", "title": "Goblet Squat", "primary_muscle_group": "quadriceps"},
            {"id": "A2", "title": "Warm Up", "primary_muscle_group": "full_body"},
            {"id": "A3", "title": "Incline Bench Press (Dumbbell)", "primary_muscle_group": "chest"},
            {"id": "A4", "title": "Forearm Curl", "primary_muscle_group": "forearms"},
        ],
    )
    (data / "lifting" / "program.json").write_text(
        json.dumps({
            "program_version": 1,
            "sessions": [
                {"title": "Arms (optional)", "exercises": [
                    {"exercise_template_id": "A2", "title": "Warm Up"},
                    {"exercise_template_id": "A3", "title": "Incline Bench Press (Dumbbell)"},
                    {"exercise_template_id": "A4", "title": "Forearm Curl"},
                ]},
                {"title": "Legs", "exercises": [
                    {"exercise_template_id": "A1", "title": "Goblet Squat"},
                ]},
            ],
        }),
        encoding="utf-8",
    )
    _write(
        data / "lifting" / "workouts" / "2030-01" / "w1.yaml",
        {
            "id": "w1",
            "title": "Resilio · Upper A",
            "start_time": "2030-01-07T17:00:00Z",
            "exercises": [{
                "index": 0,
                "title": "Incline Bench Press (Dumbbell)",
                "exercise_template_id": "A3",
                "sets": [{"index": 0, "type": "normal", "weight_kg": 30.0, "reps": 10}],
            }],
        },
    )


@pytest.fixture
def athlete(tmp_path, monkeypatch):
    write_athlete(tmp_path)
    monkeypatch.chdir(tmp_path)
    return tmp_path
