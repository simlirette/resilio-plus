"""Coach → app fitness inputs (docs/design/hyrox-ui/scores/phase-3-fitness.md).

``resilio app fitness`` writes today's ``fitness_inputs`` row: the running estimate (VDOT, treated as VO2max by
the app), the race time it gives at the goal's distance (10 km for a HYROX goal or none), and the max heart rate:
the second-highest session maximum of the last 12 months between 120 and 220 bpm, so one wrist-sensor spike is
ignored. The app turns these into the Fitness score (supabase/functions/_shared/fitness.ts).
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any, Iterable, Optional

from resilio.core.vdot.tables import RACE_DISTANCE_KM, race_seconds
from resilio.schemas.vdot import RaceDistance

RACE_GOALS = ("5k", "10k", "half_marathon", "marathon")
DEFAULT_DISTANCE = "10k"
HR_MIN, HR_MAX = 120, 220
HR_DAYS = 365
HR_MIN_SESSIONS = 3
SOURCE = "coach_estimate"


def race_distance(goal_type: object) -> str:
    """The goal's race distance (a GoalType or its value); 10 km for a HYROX goal, general fitness or no goal."""
    g = str(getattr(goal_type, "value", goal_type) or "").lower()
    return g if g in RACE_GOALS else DEFAULT_DISTANCE


def race_time_s(vdot: float, distance: str) -> int:
    """Race time (s) at ``distance`` for ``vdot``, from the published equations."""
    return round(race_seconds(float(vdot), RACE_DISTANCE_KM[RaceDistance(distance)]))


def second_max_hr(sessions: Iterable[tuple[date, Optional[float]]], today: date) -> Optional[tuple[int, date]]:
    """Second-highest session max (120-220 bpm) of the 12 months up to ``today``, with its day.

    Fewer than 3 sessions with heart rate in that time → None."""
    since = today - timedelta(days=HR_DAYS)
    with_hr = [(d, float(hr)) for d, hr in sessions if hr and since < d <= today]
    if len(with_hr) < HR_MIN_SESSIONS:
        return None
    ok = sorted((s for s in with_hr if HR_MIN <= s[1] <= HR_MAX), key=lambda s: (-s[1], s[0]))
    if len(ok) < 2:
        return None
    day, hr = ok[1]
    return int(round(hr)), day


def fitness_row(
    athlete_id: str, today: date, vdot: float, confidence: str, distance: str,
    max_hr: Optional[tuple[int, date]], now: str,
) -> dict[str, Any]:
    return {
        "athlete_id": athlete_id,
        "day": today.isoformat(),
        "vdot": vdot,
        "confidence": str(confidence),
        "source": SOURCE,
        "race_distance": distance,
        "race_time_s": race_time_s(vdot, distance),
        "max_hr": max_hr[0] if max_hr else None,
        "max_hr_day": max_hr[1].isoformat() if max_hr else None,
        "updated_at": now,
    }


def push_fitness(db: Any, row: dict[str, Any]) -> None:
    """Upsert the day's row (one row a day: a second run the same day replaces it)."""
    db.upsert("fitness_inputs", [row], on_conflict="athlete_id,day")
