"""Turn metrics into 0-100 scores and ring data. Higher is always better."""
from __future__ import annotations

from datetime import date, timedelta
from typing import Optional

Points = list[tuple[float, float]]
Series = list[tuple[date, float]]

MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def short_date(day: date) -> str:
    return f"{day.day} {MONTHS[day.month - 1]}"


def _interpolate(value: float, points: Points) -> int:
    if value <= points[0][0]:
        return round(points[0][1])
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        if value <= x1:
            return round(y0 + (value - x0) * (y1 - y0) / (x1 - x0))
    return round(points[-1][1])


def fitness_score(change_7d: float) -> int:
    return _interpolate(change_7d, [(-6, 0), (-3, 34), (0, 67), (3, 100)])


def fatigue_score(fatigue_to_fitness: float) -> int:
    return _interpolate(fatigue_to_fitness, [(1.0, 100), (1.3, 67), (1.5, 34), (2.0, 0)])


def form_score(form: float) -> int:
    return _interpolate(
        form, [(-40, 0), (-25, 34), (-10, 67), (5, 100), (15, 67), (25, 34), (40, 0)]
    )


def last_activity_score(days_since: float) -> int:
    return _interpolate(days_since, [(1, 100), (3, 67), (7, 34), (14, 0)])


def load_ratio_score(ratio: float) -> int:
    return _interpolate(
        ratio, [(0, 0), (0.8, 67), (1.05, 100), (1.3, 67), (1.5, 34), (2.0, 0)]
    )


def color_for(score: int) -> str:
    if score >= 67:
        return "green"
    if score >= 34:
        return "yellow"
    return "red"


def ring(name: str, raw: str, score: Optional[int]) -> dict:
    return {
        "name": name,
        "raw": raw,
        "score": score,
        "color": color_for(score) if score is not None else None,
    }


def _empty(name: str, values: Series) -> dict:
    raw = f"Last data {short_date(values[-1][0])}" if values else "Waiting for data"
    return ring(name, raw, None)


def _is_fresh(values: Series, today: date, days: int) -> bool:
    return bool(values) and (today - values[-1][0]).days <= days


def _baseline(values: Series, today: date) -> Optional[float]:
    start = today - timedelta(days=28)
    window = [v for d, v in values if d >= start]
    return sum(window) / len(window) if len(window) >= 7 else None


def sleep_ring(values: Series, today: date) -> dict:
    if not _is_fresh(values, today, 3):
        return _empty("Sleep", values)
    score = round(values[-1][1])
    return ring("Sleep", f"Score {score}", score)


def hrv_ring(values: Series, today: date) -> dict:
    baseline = _baseline(values, today)
    if not _is_fresh(values, today, 3) or not baseline:
        return _empty("HRV", values)
    latest = values[-1][1]
    change = (latest - baseline) / baseline * 100
    score = _interpolate(change, [(-25, 0), (-10, 34), (0, 67), (10, 100)])
    return ring("HRV", f"{round(latest)} ms", score)


def resting_hr_ring(values: Series, today: date) -> dict:
    baseline = _baseline(values, today)
    if not _is_fresh(values, today, 3) or baseline is None:
        return _empty("Resting HR", values)
    latest = values[-1][1]
    score = _interpolate(latest - baseline, [(-3, 100), (0, 67), (3, 34), (8, 0)])
    return ring("Resting HR", f"{round(latest)} bpm", score)


def vo2max_ring(values: Series, today: date) -> dict:
    if not _is_fresh(values, today, 90):
        return _empty("VO2max", values)
    start = today - timedelta(days=365)
    best = max(v for d, v in values if d >= start)
    latest = values[-1][1]
    score = _interpolate(latest / best, [(0.90, 0), (0.95, 34), (0.98, 67), (1.0, 100)])
    return ring("VO2max", f"{latest:g}", score)
