"""Loaders and typed lookups for the HYROX data files.

Every number comes from a JSON file in this package that names its source, tier and review date
(spec HX1). Nothing here invents a value: a missing entry returns ``None``.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Optional

DATA_DIR = Path(__file__).parent

# Station key -> field in divisions.json holding its race load (kg).
_LOAD_FIELD = {
    "sled_push": "sled_push_kg",
    "sled_pull": "sled_pull_kg",
    "farmers_carry": "farmers_kg_each",
    "sandbag_lunges": "sandbag_kg",
    "wall_balls": "wall_ball_kg",
}


class HyroxDataError(Exception):
    """A HYROX data file is missing or malformed, or a key is unknown."""


@lru_cache(maxsize=None)
def load_json(name: str) -> dict[str, Any]:
    path = DATA_DIR / name
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise HyroxDataError(f"HYROX data file missing: {name}") from exc
    except json.JSONDecodeError as exc:
        raise HyroxDataError(f"HYROX data file malformed: {name} ({exc})") from exc


def load_divisions() -> dict[str, Any]:
    return load_json("divisions.json")


def division_keys() -> list[str]:
    return list(load_divisions()["divisions"])


def _division(division: str) -> dict[str, Any]:
    table = load_divisions()["divisions"]
    if division not in table:
        raise HyroxDataError(f"unknown division '{division}' (known: {', '.join(table)})")
    return table[division]


def stations() -> list[dict[str, Any]]:
    return sorted(load_divisions()["stations"], key=lambda s: s["order"])


def race_load(division: str, station: str) -> Optional[float]:
    """Race load in kg (per hand for farmers carry); None for unloaded stations."""
    row = _division(division)
    field = _LOAD_FIELD.get(station)
    return None if field is None else row[field]


def wall_ball_target_m(division: str) -> float:
    return _division(division)["wall_ball_target_m"]


def erg_damper_preset() -> int:
    return load_divisions()["erg_presets"]["damper"]


def bracket_for(finish_seconds: int) -> Optional[dict[str, Any]]:
    for row in load_json("run_pace_by_finish.json")["brackets"]:
        if row["min_s"] <= finish_seconds <= row["max_s"]:
            return row
    return None


def bracket_pace(division: str, finish_seconds: int) -> Optional[int]:
    """Average run pace (s/km) of finishers in the goal's 5-minute bracket; None outside the table."""
    _division(division)
    row = bracket_for(finish_seconds)
    return None if row is None else row["pace_s_per_km"].get(division)


def elite_time(sex: str, segment: str) -> Optional[int]:
    seg = load_json("elite_reference.json")["segments"].get(segment)
    return None if seg is None else seg.get(sex)


def elite_comparable(segment: str) -> bool:
    seg = load_json("elite_reference.json")["segments"].get(segment)
    return bool(seg and seg["comparable_across_venues"])


def substitutes_for(station: str) -> list[dict[str, Any]]:
    return list(load_json("station_substitutes.json")["substitutes"].get(station, []))


def station_requires(station: str) -> list[str]:
    return list(load_json("station_substitutes.json")["station_requires"].get(station, []))
