from resilio.dashboard import read_model
from tests.unit.dashboard_helpers import athlete, TODAY  # noqa: F401


def test_calendar_month_grid(athlete):
    data = read_model.calendar_page("2030-01", TODAY)
    assert data["range"] == {"first": "2030-01", "last": "2030-03"}
    assert data["today"] == "2030-01-16"
    assert data["weeks"][0]["days"][0]["date"] == "2029-12-31"
    assert data["weeks"][1]["plan"] == {"number": 1, "km": 10.0}
    states = {d["date"]: [e["state"] for e in d["entries"]] for w in data["weeks"] for d in w["days"]}
    assert states["2030-01-08"] == ["done"]
    assert states["2030-01-10"] == ["missed"]
    assert states["2030-01-12"] == ["extra"]
    assert states["2030-01-17"] == ["planned", "planned"]


def test_calendar_day_detail(athlete):
    days = {d["date"]: d for w in read_model.calendar_page("2030-01", TODAY)["weeks"] for d in w["days"]}
    run = days["2030-01-17"]["entries"][0]["detail"]
    assert {"label": "Warm-up", "value": "1.5 km"} in run["rows"]
    assert {"label": "Main set", "value": "3 × 4 min at 5:00-5:10"} in run["rows"]
    assert {"label": "Recovery", "value": "3 min easy jog"} in run["rows"]
    lift = days["2030-01-17"]["entries"][1]["detail"]
    assert lift["exercises"] == [{"title": "Goblet Squat", "scheme": "2 × 8–10"}]
    done = days["2030-01-08"]["entries"][0]["detail"]
    assert {"label": "Logged", "value": "4.2 km"} in done["rows"]
    assert {"label": "Source", "value": "Strava"} in done["rows"]


def test_calendar_rejects_bad_month(athlete):
    assert read_model.calendar_page("nope", TODAY) == {"error": "Invalid month"}


def test_plan_weeks_table(athlete):
    data = read_model.plan_page(TODAY)
    assert data["current_week"] == 2
    first, second, third = data["weeks"]
    assert first["logged_km"] == 4.2
    assert second["logged_km"] is None
    assert third["recovery"] is True
    assert first["lifting"] == {"focus": "Hypertrophy", "sets": 18}
    assert [p["name"] for p in data["phases"]] == ["Base", "Build"]
    assert data["phases"][0]["weeks"] == 2
    assert data["phases"][0]["current"] is True


def test_paces_include_goal_pace(athlete):
    paces = read_model.plan_page(TODAY)["paces"]
    assert paces["vdot"] == 35
    assert paces["rows"][-1] == {"name": "Goal 10K pace", "pace": "5:00", "goal": True}


def test_program_grouped_by_muscle_without_optional(athlete):
    arms, legs = read_model.plan_page(TODAY)["program"]
    assert arms["name"] == "Arms"
    assert arms["exercise_count"] == 3
    assert arms["groups"] == [
        {"group": "Warm-up", "exercises": ["Warm Up"]},
        {"group": "Chest", "exercises": ["Incline Bench Press (Dumbbell)"]},
        {"group": "Forearms", "exercises": ["Forearm Curl"]},
    ]
    assert legs["groups"] == [{"group": "Quads", "exercises": ["Goblet Squat"]}]


def test_logged_km_includes_all_run_sports():
    acts = [
        {"date": "2030-01-08", "sport_type": "run", "distance_km": 4.0},
        {"date": "2030-01-09", "sport_type": "track_run", "distance_km": 2.5},
        {"date": "2030-01-09", "sport_type": "walk", "distance_km": 9.0},
    ]
    assert read_model._logged_run_km(acts) == {"2030-01-07": 6.5}


def test_calendar_detail_omits_missing_distance(athlete):
    import yaml

    path = athlete / "data" / "plans" / "current_plan.yaml"
    plan = yaml.safe_load(path.read_text(encoding="utf-8"))
    plan["weeks"][1]["workouts"][0]["distance_km"] = None
    path.write_text(yaml.safe_dump(plan), encoding="utf-8")
    days = {d["date"]: d for w in read_model.calendar_page("2030-01", TODAY)["weeks"] for d in w["days"]}
    labels = [r["label"] for r in days["2030-01-17"]["entries"][0]["detail"]["rows"]]
    assert "Planned" not in labels
    assert "Pace" in labels


def test_main_set_accepts_every_interval_shape():
    assert read_model._main_set({"distance": "1000m", "reps": 4}) == "4 × 1000m"
    assert read_model._main_set({"duration_minutes": 4, "pace": "5:00"}) == "4 min at 5:00"
    assert read_model._main_set({"repetitions": 3, "duration_minutes": 4, "pace": "5:00"}) == "3 × 4 min at 5:00"
