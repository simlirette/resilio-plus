"""Pick one value per wellness field per day from the raw sources. Pure: no I/O."""
from __future__ import annotations

import math
from typing import Any, Mapping, Optional

SOURCES = ("polar", "intervals")

#: field -> (unit, origin, definition). origin: measured | provider_derived (vendor score).
FIELDS: dict[str, tuple[str, str, str]] = {
    "hrv": ("ms", "measured", "Nightly average HRV (RMSSD), Polar Nightly Recharge window"),
    "avgSleepingHR": ("bpm", "measured", "Average heart rate during sleep (Nightly Recharge window)"),
    "restingHR": ("bpm", "measured", "Resting heart rate reported by Garmin via Intervals.icu"),
    "sleepSecs": ("s", "measured", "Total sleep (light + deep + REM)"),
    "lightSecs": ("s", "measured", "Light sleep"),
    "deepSecs": ("s", "measured", "Deep sleep"),
    "remSecs": ("s", "measured", "REM sleep"),
    "interruptionSecs": ("s", "measured", "Total interruptions during sleep"),
    "sleepScore": ("1-100", "provider_derived", "Vendor sleep score"),
    "breathingRate": ("breaths/min", "measured", "Nightly average breathing rate"),
    "ansCharge": ("-10..10", "provider_derived", "Polar ANS charge"),
    "rechargeStatus": ("1-6", "provider_derived", "Polar Nightly Recharge status"),
    "steps": ("steps", "measured", "Daily steps"),
    "activeKcal": ("kcal", "provider_derived", "Active energy estimate"),
    "vo2max": ("ml/kg/min", "provider_derived", "Garmin VO2max estimate via Intervals.icu"),
}

_POLAR_FIRST = ["polar", "intervals"]
DEFAULT_PRIORITY: dict[str, list[str]] = {
    **{field: list(_POLAR_FIRST) for field in (
        "hrv", "avgSleepingHR", "sleepSecs", "lightSecs", "deepSecs", "remSecs", "interruptionSecs",
        "sleepScore", "breathingRate", "ansCharge", "rechargeStatus", "steps", "activeKcal",
    )},
    "restingHR": ["intervals"],
    "vo2max": ["intervals"],
}

BOUNDS: dict[str, tuple[float, float]] = {
    "restingHR": (30, 100),
    "avgSleepingHR": (30, 110),
    "hrv": (5, 250),
    "sleepSecs": (3600, 57600),
    "breathingRate": (6, 30),
    "sleepScore": (0, 100),
    "steps": (1, 100000),
    "vo2max": (20, 90),
    "ansCharge": (-10, 10),
    "rechargeStatus": (1, 6),
}


def flatten(day_record: Mapping[str, Any]) -> dict[str, Any]:
    """Merge the `values` of every group of one source's day."""
    out: dict[str, Any] = {}
    for group in (day_record or {}).values():
        if isinstance(group, Mapping):
            for key, value in (group.get("values") or {}).items():
                if value is not None:
                    out.setdefault(key, value)
    return out


def _reason(field: str, value: Any, bounds: Mapping[str, tuple[float, float]]) -> Optional[str]:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return "not a number"
    if isinstance(value, float) and math.isnan(value):
        return "not a number"
    limits = bounds.get(field)
    if limits and not (limits[0] <= value <= limits[1]):
        return f"outside {limits[0]:g}-{limits[1]:g}"
    return None


def resolve(
    raw_by_source: Mapping[str, Mapping[str, Any]],
    priority: Mapping[str, list[str]] = DEFAULT_PRIORITY,
    bounds: Mapping[str, tuple[float, float]] = BOUNDS,
) -> dict[str, dict]:
    days = sorted({day for source in raw_by_source.values() for day in source})
    out: dict[str, dict] = {}
    for day in days:
        flat = {name: flatten(raw_by_source[name].get(day) or {}) for name in raw_by_source}
        row: dict[str, Any] = {}
        src: dict[str, str] = {}
        rejected: dict[str, list[dict]] = {}
        for field, order in priority.items():
            for name in order:
                value = flat.get(name, {}).get(field)
                if value is None:
                    continue
                reason = _reason(field, value, bounds)
                if reason:
                    rejected.setdefault(field, []).append({"value": value, "source": name, "reason": reason})
                    continue
                row[field] = value
                src[field] = name
                break
        if src:
            row["_src"] = src
        if rejected:
            row["_rejected"] = rejected
        if row:
            out[day] = row
    return out


def load_priority(settings: Optional[Mapping[str, Any]]) -> dict[str, list[str]]:
    """DEFAULT_PRIORITY with overrides from settings.yaml `wellness.source_priority`."""
    overrides = ((settings or {}).get("wellness") or {}).get("source_priority") or {}
    if not isinstance(overrides, Mapping):
        raise ValueError("wellness.source_priority must be a mapping of field to source list")
    merged = {field: list(order) for field, order in DEFAULT_PRIORITY.items()}
    for field, order in overrides.items():
        if field not in FIELDS or not isinstance(order, list) or not order or not all(s in SOURCES for s in order):
            raise ValueError(f"wellness.source_priority.{field} must list sources from {SOURCES}")
        merged[field] = list(order)
    return merged
