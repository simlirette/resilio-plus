"""Map Strava activities to HYROX sport types from their names (spec D7).

Only non-run Strava types are candidates, and only a keyword in the name triggers a HYROX type,
so athletes without HYROX sessions keep today's mapping. Runs always stay runs: their kilometres
are real running volume.
"""

from __future__ import annotations

import re
from typing import Optional

from resilio.schemas.activity import SportType

CANDIDATE_TYPES = {
    "hiit", "highintensityintervaltraining", "workout", "crossfit",
    "weighttraining", "rowing", "virtualrow",
}

_SIM = re.compile(r"\b(simulation|sim|brick)\b")
_STATION_FAMILIES = {
    "sled": re.compile(r"\b(sled|prowler)\b"),
    "lunge_wb": re.compile(r"lunge|wall[\s-]?balls?\b"),
    "ski": re.compile(r"\bski[\s-]?erg\b"),
    "row": re.compile(r"\brow[\s-]?erg\b|\bconcept\s?2\b|\bc2 row\b"),
}
_GENERIC = re.compile(r"\b(hyrox|roxzone)\b")

_FAMILY_TYPE = {
    "sled": SportType.HYROX_SLED,
    "lunge_wb": SportType.HYROX_LUNGE_WB,
    "ski": SportType.SKI_ERG,
    "row": SportType.ROW_ERG,
}


def classify_hyrox(strava_type: str, name: Optional[str], sub_type: Optional[str] = None) -> Optional[SportType]:
    """Return a HYROX SportType for a keyword-named, non-run activity; otherwise None."""
    types = {t.lower() for t in (strava_type, sub_type) if t}
    if not name or not (types & CANDIDATE_TYPES):
        return None
    text = name.lower()
    if _SIM.search(text):
        return SportType.HYROX_SIM
    families = [fam for fam, rx in _STATION_FAMILIES.items() if rx.search(text)]
    if len(families) == 1:
        return _FAMILY_TYPE[families[0]]
    if len(families) > 1 or _GENERIC.search(text):
        return SportType.HYROX_STATION
    return None
