"""
VDOT table: race times and training paces for VDOT 30-85.

Every row is computed from the published Daniels-Gilbert equations (Oxygen Power, 1979; the ones behind the
tables of Daniels' Running Formula), with v in m/min and t in minutes:

    VO2(v)  = -4.60 + 0.182258 v + 0.000104 v^2
    frac(t) = 0.8 + 0.1894393 e^(-0.012778 t) + 0.2989558 e^(-0.1932605 t)
    VDOT    = VO2(distance / t) / frac(t)

Paces: threshold = speed at 88 % of VDOT, interval = 95-100 %, marathon = predicted marathon pace,
repetition = predicted mile pace. Easy = 64-70 %, inside Daniels' 59-74 %: the band of the table used before.
"""

import math
from typing import Dict, List, Optional

from resilio.schemas.vdot import RaceDistance, VDOTTableEntry

VDOT_MIN, VDOT_MAX = 30, 85

RACE_DISTANCE_KM: Dict[RaceDistance, float] = {
    RaceDistance.MILE: 1.609344,
    RaceDistance.FIVE_K: 5.0,
    RaceDistance.TEN_K: 10.0,
    RaceDistance.FIFTEEN_K: 15.0,
    RaceDistance.HALF_MARATHON: 21.0975,
    RaceDistance.MARATHON: 42.195,
}

EASY_SHARES = (0.70, 0.64)  # (fast end, slow end), share of VDOT
THRESHOLD_SHARE = 0.88
INTERVAL_SHARES = (1.00, 0.95)
HALF_WIDTH_S = 6  # marathon, threshold and repetition are one published pace: shown as pace +/- 6 s/km


# ============================================================
# EQUATIONS
# ============================================================


def oxygen_cost(meters_per_minute: float) -> float:
    """Oxygen cost (ml/kg/min) of running at a speed."""
    return -4.60 + 0.182258 * meters_per_minute + 0.000104 * meters_per_minute**2


def sustainable_share(minutes: float) -> float:
    """Share of VO2max that can be held for a race of this duration."""
    return 0.8 + 0.1894393 * math.exp(-0.012778 * minutes) + 0.2989558 * math.exp(-0.1932605 * minutes)


def vdot_from_race(distance_km: float, seconds: float) -> float:
    """VDOT (not rounded, no limits) of a race."""
    minutes = seconds / 60
    return oxygen_cost(distance_km * 1000 / minutes) / sustainable_share(minutes)


def race_seconds(vdot: float, distance_km: float) -> float:
    """Race time for a VDOT: the inverse of vdot_from_race, by bisection (a slower time is a lower VDOT)."""
    fast, slow = distance_km * 60, distance_km * 1200  # 1:00 to 20:00 per km
    for _ in range(60):
        mid = (fast + slow) / 2
        if vdot_from_race(distance_km, mid) > vdot:
            fast = mid
        else:
            slow = mid
    return (fast + slow) / 2


def pace_at(oxygen: float) -> float:
    """Pace (s/km) whose oxygen cost is ``oxygen``: the positive root of oxygen_cost."""
    b, a = 0.182258, 0.000104
    speed = (-b + math.sqrt(b * b + 4 * a * (oxygen + 4.60))) / (2 * a)
    return 60000 / speed


# ============================================================
# TABLE
# ============================================================


def _entry(vdot: int) -> VDOTTableEntry:
    times = {d: race_seconds(vdot, km) for d, km in RACE_DISTANCE_KM.items()}

    def around(pace: float) -> tuple[int, int]:
        return round(pace) - HALF_WIDTH_S, round(pace) + HALF_WIDTH_S

    marathon = around(times[RaceDistance.MARATHON] / RACE_DISTANCE_KM[RaceDistance.MARATHON])
    threshold = around(pace_at(THRESHOLD_SHARE * vdot))
    repetition = around(times[RaceDistance.MILE] / RACE_DISTANCE_KM[RaceDistance.MILE])
    easy = [round(pace_at(share * vdot)) for share in EASY_SHARES]
    interval = [round(pace_at(share * vdot)) for share in INTERVAL_SHARES]
    return VDOTTableEntry(
        vdot=vdot,
        mile_seconds=round(times[RaceDistance.MILE]),
        five_k_seconds=round(times[RaceDistance.FIVE_K]),
        ten_k_seconds=round(times[RaceDistance.TEN_K]),
        fifteen_k_seconds=round(times[RaceDistance.FIFTEEN_K]),
        half_marathon_seconds=round(times[RaceDistance.HALF_MARATHON]),
        marathon_seconds=round(times[RaceDistance.MARATHON]),
        easy_min_sec_per_km=easy[0],
        easy_max_sec_per_km=easy[1],
        marathon_min_sec_per_km=marathon[0],
        marathon_max_sec_per_km=marathon[1],
        threshold_min_sec_per_km=threshold[0],
        threshold_max_sec_per_km=threshold[1],
        interval_min_sec_per_km=interval[0],
        interval_max_sec_per_km=interval[1],
        repetition_min_sec_per_km=repetition[0],
        repetition_max_sec_per_km=repetition[1],
    )


VDOT_TABLE: List[VDOTTableEntry] = [_entry(vdot) for vdot in range(VDOT_MIN, VDOT_MAX + 1)]
VDOT_BY_VALUE: Dict[int, VDOTTableEntry] = {entry.vdot: entry for entry in VDOT_TABLE}


def get_vdot_entry(vdot: int) -> Optional[VDOTTableEntry]:
    """Table row of a whole VDOT (30-85), None outside."""
    return VDOT_BY_VALUE.get(vdot)
