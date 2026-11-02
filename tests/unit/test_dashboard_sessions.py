from datetime import date

from resilio.dashboard import sessions

TODAY = date(2030, 1, 16)
PLAN = {"weeks": [{
    "workouts": [
        {"date": "2030-01-08", "workout_type": "easy", "distance_km": 4.0},
        {"date": "2030-01-09", "workout_type": "long_run", "distance_km": 6.0},
        {"date": "2030-01-17", "workout_type": "intervals", "distance_km": 5.5},
    ],
    "strength_sessions": [{"date": "2030-01-17", "session_type": "legs", "time_of_day": "18:00"}],
}]}
ACTIVITIES = [
    {"date": "2030-01-08", "sport_type": "run", "name": "Run", "distance_km": 4.2},
    {"date": "2030-01-12", "sport_type": "strength", "name": "Resilio · Thu · Arms (optional)"},
]


def by_day():
    return sessions.entries_by_day(PLAN, ACTIVITIES, TODAY)


def test_states():
    days = by_day()
    assert days["2030-01-08"][0]["state"] == "done"
    assert days["2030-01-09"][0]["state"] == "missed"
    assert days["2030-01-12"][0]["state"] == "extra"
    assert {e["state"] for e in days["2030-01-17"]} == {"planned"}


def test_today_with_no_activity_stays_planned():
    plan = {"weeks": [{"workouts": [{"date": "2030-01-16", "workout_type": "easy", "distance_km": 3.0}]}]}
    assert sessions.entries_by_day(plan, [], TODAY)["2030-01-16"][0]["state"] == "planned"


def test_labels():
    days = by_day()
    assert days["2030-01-08"][0]["label"] == "Easy 4.2 km"
    assert days["2030-01-08"][0]["title"] == "Easy run"
    assert days["2030-01-12"][0]["label"] == "Arms"
    assert days["2030-01-17"][1]["label"] == "Legs"


def test_run_labels_without_distance():
    plan = {"weeks": [{"workouts": [
        {"date": "2030-01-08", "workout_type": "easy", "distance_km": None},
        {"date": "2030-01-09", "workout_type": "easy", "distance_km": 3.0},
    ]}]}
    treadmill = [{"date": "2030-01-09", "sport_type": "run", "name": "Treadmill", "distance_km": None}]
    days = sessions.entries_by_day(plan, treadmill, TODAY)
    assert days["2030-01-08"][0]["label"] == "Easy"
    assert days["2030-01-09"][0]["label"] == "Easy 3 km (planned)"


def test_unnamed_activity_falls_back_to_sport():
    walk = [{"date": "2030-01-09", "sport_type": "walk", "name": None}]
    entry = sessions.entries_by_day(None, walk, TODAY)["2030-01-09"][0]
    assert entry["label"] == "Walk"
    assert entry["title"] == "Walk"


def test_verdict_joins_sessions_or_rests():
    assert sessions.day_verdict(by_day()["2030-01-17"]) == "Intervals + Legs"
    assert sessions.day_verdict([]) == "Rest"


def test_next_session_skips_today():
    assert sessions.next_session(PLAN, date(2030, 1, 9)) == {
        "label": "Intervals + Legs", "date": "2030-01-17", "time": "18:00",
    }
    assert sessions.next_session(PLAN, date(2030, 2, 1)) is None


def test_every_run_sport_counts_as_a_run():
    plan = {"weeks": [{"workouts": [{"date": "2030-01-08", "workout_type": "easy", "distance_km": 3.0}]}]}
    trail = [{"date": "2030-01-08", "sport_type": "trail_run", "name": "Hills", "distance_km": 3.4}]
    assert sessions.entries_by_day(plan, trail, TODAY)["2030-01-08"][0]["state"] == "done"
    extra = [{"date": "2030-01-09", "sport_type": "treadmill_run", "name": "Gym", "distance_km": 5.0}]
    assert sessions.entries_by_day(None, extra, TODAY)["2030-01-09"][0]["label"] == "Run 5.0 km"


def test_rest_rows_are_not_sessions():
    plan = {"weeks": [{"workouts": [{"date": "2030-01-08", "workout_type": "rest", "distance_km": 0}]}]}
    assert sessions.entries_by_day(plan, [], TODAY) == {}
    assert sessions.next_session(plan, date(2030, 1, 1)) is None
