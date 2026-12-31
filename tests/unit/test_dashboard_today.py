from datetime import date

from resilio.dashboard import read_model
from tests.unit.dashboard_helpers import athlete, TODAY  # noqa: F401


def test_today_session_and_next(athlete):
    data = read_model.today_page(TODAY)
    assert data["session"]["label"] == "Rest"
    assert data["session"]["next"] == {"label": "Intervals + Legs", "date": "2030-01-17", "time": "18:00"}


def test_today_rings(athlete):
    rings = {r["name"]: r for r in read_model.today_page(TODAY)["rings"]}
    assert list(rings) == ["Training base", "Fatigue", "Form", "Last activity"]
    assert rings["Training base"]["raw"] == "10.0"
    assert rings["Fatigue"]["score"] == 100
    assert rings["Last activity"]["raw"] == "12 Jan"


def test_goal_chart(athlete):
    goal = read_model.today_page(TODAY)["goal"]
    assert goal["title"] == "10K in 50:00"
    assert goal["target_seconds"] == 3000
    assert goal["days_left"] == 67
    assert goal["now_seconds"] == goal["estimate"][-1]["seconds"]
    assert goal["estimate"][0]["date"] == "2030-01-05"
    assert goal["estimate"][-1]["date"] == "2030-01-16"
    assert goal["needed"]["from"]["date"] == "2030-01-07"
    assert goal["needed"]["to"] == {"date": "2030-03-24", "seconds": 3000}


def test_week_has_seven_days(athlete):
    week = read_model.today_page(TODAY)["week"]
    assert week["number"] == 2 and week["total"] == 3 and week["km"] == 12.0
    assert [d["date"] for d in week["days"]][0] == "2030-01-14"
    assert len(week["days"]) == 7
    assert week["days"][2]["is_today"] is True
    assert week["days"][3]["items"][0] == {"label": "Intervals", "detail": "5.5 km"}
    assert week["days"][3]["items"][1] == {"label": "Legs", "detail": "18:00"}


def test_missing_plan_still_loads_rings(athlete):
    (athlete / "data" / "plans" / "current_plan.yaml").unlink()
    data = read_model.today_page(TODAY)
    assert data["plan_missing"] is True
    assert data["week"] is None
    assert len(data["rings"]) == 4


def test_malformed_metrics_marks_section(athlete):
    (athlete / "data" / "metrics" / "daily" / "2030-01-16.yaml").write_text("a: [", encoding="utf-8")
    assert read_model.today_page(TODAY)["rings"] == {"error": "Couldn't read this data"}


def test_steps_cover_last_seven_days_with_gaps(athlete):
    target = athlete / "data" / "wellness" / "2030-01.yaml"
    target.parent.mkdir(parents=True)
    target.write_text(
        "days:\n  '2030-01-09': {steps: 900}\n  '2030-01-10': {steps: 1000}\n  '2030-01-15': {steps: 12000}\n",
        encoding="utf-8",
    )
    steps = read_model.today_page(TODAY)["steps"]
    assert len(steps) == 7
    assert steps[0] == {"date": "2030-01-10", "steps": 1000}
    assert steps[1] == {"date": "2030-01-11", "steps": None}
    assert steps[5] == {"date": "2030-01-15", "steps": 12000}
    assert steps[6] == {"date": "2030-01-16", "steps": None}


def test_steps_are_empty_days_without_wellness(athlete):
    steps = read_model.today_page(TODAY)["steps"]
    assert [s["steps"] for s in steps] == [None] * 7


def test_section_survives_wrong_yaml_shape(athlete):
    target = athlete / "data" / "wellness" / "2030-01.yaml"
    target.parent.mkdir(parents=True)
    target.write_text("- not\n- a mapping\n", encoding="utf-8")
    assert read_model.today_page(TODAY)["steps"] == {"error": "Couldn't read this data"}


def _blank_run_distance(root):
    import yaml

    path = root / "data" / "plans" / "current_plan.yaml"
    plan = yaml.safe_load(path.read_text(encoding="utf-8"))
    plan["weeks"][1]["workouts"][0]["distance_km"] = None
    path.write_text(yaml.safe_dump(plan), encoding="utf-8")


def test_run_without_distance_keeps_page_alive(athlete):
    _blank_run_distance(athlete)
    week = read_model.today_page(TODAY)["week"]
    assert week["days"][3]["items"][0] == {"label": "Intervals", "detail": ""}


def test_week_error_stays_in_its_section(athlete):
    import yaml

    path = athlete / "data" / "plans" / "current_plan.yaml"
    plan = yaml.safe_load(path.read_text(encoding="utf-8"))
    del plan["weeks"][1]["target_volume_km"]
    path.write_text(yaml.safe_dump(plan), encoding="utf-8")
    data = read_model.today_page(TODAY)
    assert data["week"] == {"error": "Couldn't read this data"}
    assert len(data["rings"]) == 4


def test_goal_without_any_result_has_no_chart_data(athlete):
    import yaml

    path = athlete / "data" / "athlete" / "profile.yaml"
    profile = yaml.safe_load(path.read_text(encoding="utf-8"))
    profile["personal_bests"] = {}
    path.write_text(yaml.safe_dump(profile), encoding="utf-8")
    goal = read_model.today_page(TODAY)["goal"]
    assert goal["title"] == "10K in 50:00"
    assert goal["now_seconds"] is None
    assert goal["estimate"] == []
    assert goal["needed"] is None
