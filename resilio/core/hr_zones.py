"""Heart rate zones from one anchor.

The zone tables are written in % of max heart rate, with the threshold at 90 % (top of the threshold zone).
A stored threshold heart rate wins over the measured max: the tables stay the same, but they are read on
the max that puts 90 % exactly on that threshold (threshold / 0.90). With no threshold, nothing changes.
"""

from typing import Optional, Tuple

THRESHOLD_SHARE_OF_MAX = 0.90


def percent_of_max(
    heart_rate: float, max_hr: Optional[float], threshold_hr: Optional[float] = None
) -> Optional[float]:
    """A heart rate on the "% of max" scale of the zone tables; None without any anchor."""
    if threshold_hr:
        return heart_rate / threshold_hr * THRESHOLD_SHARE_OF_MAX * 100
    if max_hr:
        return heart_rate / max_hr * 100
    return None


def hr_range(
    low: float, high: float, max_hr: Optional[float], threshold_hr: Optional[float] = None
) -> Optional[Tuple[int, int]]:
    """Zone (shares of max, e.g. 0.65-0.75) in bpm; None without any anchor. Never above the measured max."""
    if threshold_hr:
        lo, hi = (round(threshold_hr * share / THRESHOLD_SHARE_OF_MAX) for share in (low, high))
        return (min(lo, int(max_hr)), min(hi, int(max_hr))) if max_hr else (lo, hi)
    if max_hr:
        return int(max_hr * low), int(max_hr * high)
    return None
