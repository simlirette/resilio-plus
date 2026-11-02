from datetime import date, timedelta

import pytest

from resilio.dashboard import scores

TODAY = date(2030, 1, 16)


@pytest.mark.parametrize(
    "fn,value,expected",
    [
        (scores.fitness_score, -7, 0),
        (scores.fitness_score, -6, 0),
        (scores.fitness_score, -3, 34),
        (scores.fitness_score, 0, 67),
        (scores.fitness_score, 3, 100),
        (scores.fitness_score, 9, 100),
        (scores.fatigue_score, 0.5, 100),
        (scores.fatigue_score, 1.3, 67),
        (scores.fatigue_score, 1.5, 34),
        (scores.fatigue_score, 2.0, 0),
        (scores.form_score, -40, 0),
        (scores.form_score, -25, 34),
        (scores.form_score, -10, 67),
        (scores.form_score, 5, 100),
        (scores.form_score, 15, 67),
        (scores.form_score, 25, 34),
        (scores.form_score, 40, 0),
        (scores.last_activity_score, 1, 100),
        (scores.last_activity_score, 3, 67),
        (scores.last_activity_score, 7, 34),
        (scores.last_activity_score, 14, 0),
        (scores.load_ratio_score, 0, 0),
        (scores.load_ratio_score, 0.8, 67),
        (scores.load_ratio_score, 1.05, 100),
        (scores.load_ratio_score, 1.3, 67),
        (scores.load_ratio_score, 1.5, 34),
        (scores.load_ratio_score, 2.0, 0),
    ],
)
def test_score_tables(fn, value, expected):
    assert fn(value) == expected


def test_interpolates_between_points():
    assert scores.fitness_score(-1.5) in (50, 51)


@pytest.mark.parametrize(
    "score,color",
    [(100, "green"), (67, "green"), (66, "yellow"), (34, "yellow"), (33, "red"), (0, "red")],
)
def test_colors(score, color):
    assert scores.color_for(score) == color


def series(values, end=TODAY):
    return [(end - timedelta(days=len(values) - 1 - i), v) for i, v in enumerate(values)]


def test_resting_hr_ring_scores_against_average():
    ring = scores.resting_hr_ring(series([60] * 10 + [55]), TODAY)
    assert ring["score"] == 100
    assert ring["raw"] == "55 bpm"


def test_resting_hr_needs_seven_values():
    ring = scores.resting_hr_ring(series([60] * 6), TODAY)
    assert ring["score"] is None
    assert ring["raw"] == "Last data 16 Jan"


def test_hrv_stale_shows_last_date():
    ring = scores.hrv_ring(series([60] * 10, TODAY - timedelta(days=4)), TODAY)
    assert ring["score"] is None
    assert ring["raw"] == "Last data 12 Jan"


def test_hrv_scores_percent_change():
    ring = scores.hrv_ring(series([100] * 10 + [110]), TODAY)
    assert ring["score"] >= 95


def test_sleep_uses_score_when_recent():
    assert scores.sleep_ring(series([72]), TODAY)["score"] == 72
    stale = scores.sleep_ring(series([72], TODAY - timedelta(days=4)), TODAY)
    assert stale["score"] is None


def test_vo2max_against_twelve_month_best():
    assert scores.vo2max_ring(series([50, 49]), TODAY)["score"] == 67
    old = TODAY - timedelta(days=91)
    assert scores.vo2max_ring([(old, 50.0)], TODAY)["score"] is None


def test_no_data_waits():
    ring = scores.vo2max_ring([], TODAY)
    assert ring == {"name": "VO2max", "raw": "Waiting for data", "score": None, "color": None}
