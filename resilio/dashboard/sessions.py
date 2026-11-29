"""Compare planned sessions with logged activities."""
from __future__ import annotations

import re
from collections import defaultdict
from datetime import date
from typing import Optional

RUN_SPORTS = {"run", "trail_run", "treadmill_run", "track_run"}
SHORT = {"easy": "Easy", "long_run": "Long", "intervals": "Intervals", "strides": "Strides"}
TITLE = {"easy": "Easy run", "long_run": "Long run"}
_PREFIX = re.compile(r"^Resilio\s*.\s*")
_WEEKDAY = re.compile(r"^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s*.\s*")
_OPTIONAL = re.compile(r"\s*\(optional\)", re.I)


def clean_name(name: Optional[str]) -> str:
    text = _OPTIONAL.sub("", name or "")
    return _WEEKDAY.sub("", _PREFIX.sub("", text)).strip()


def _kind_label(kind: str) -> str:
    return SHORT.get(kind, kind.replace("_", " ").capitalize())


def _kind_title(kind: str) -> str:
    return TITLE.get(kind) or _kind_label(kind)


def _planned(plan: Optional[dict]) -> list[dict]:
    rows: list[dict] = []
    for week in (plan or {}).get("weeks") or []:
        for w in week.get("workouts") or []:
            if w.get("workout_type") == "rest":
                continue
            rows.append({"kind": "run", "date": str(w["date"]), "type": w["workout_type"], "plan": w})
        for s in week.get("strength_sessions") or []:
            rows.append({"kind": "lift", "date": str(s["date"]), "type": s["session_type"], "plan": s})
    return rows


def _entry(state: str, planned: Optional[dict], activity: Optional[dict]) -> dict:
    if planned:
        kind = planned["type"]
        if planned["kind"] == "run":
            logged = activity.get("distance_km") if activity else None
            target = planned["plan"].get("distance_km")
            if logged:
                label = f"{_kind_label(kind)} {float(logged):.1f} km"
            elif target and activity:
                label = f"{_kind_label(kind)} {target:g} km (planned)"
            elif target:
                label = f"{_kind_label(kind)} {target:g} km"
            else:
                label = _kind_label(kind)
            title = _kind_title(kind)
        else:
            label = title = kind.capitalize()
    else:
        is_run = activity["sport_type"] in RUN_SPORTS
        km = activity.get("distance_km")
        name = clean_name(activity.get("name")) or str(activity["sport_type"]).capitalize()
        label = f"Run {float(km):.1f} km" if is_run and km else name
        title = "Run" if is_run else name
    return {"state": state, "label": label, "title": title,
            "plan": planned["plan"] if planned else None,
            "kind": planned["kind"] if planned else None,
            "activity": activity}


def entries_by_day(plan: Optional[dict], activities: list[dict], today: date) -> dict[str, list[dict]]:
    planned_by_day: dict[str, list[dict]] = defaultdict(list)
    for row in _planned(plan):
        planned_by_day[row["date"]].append(row)
    acts_by_day: dict[str, list[dict]] = defaultdict(list)
    for activity in activities:
        acts_by_day[str(activity["date"])].append(activity)

    out: dict[str, list[dict]] = {}
    for day in sorted(set(planned_by_day) | set(acts_by_day)):
        remaining = list(acts_by_day[day])
        entries = []
        for row in planned_by_day[day]:
            sports = RUN_SPORTS if row["kind"] == "run" else {"strength"}
            match = next((a for a in remaining if a["sport_type"] in sports), None)
            if match:
                remaining.remove(match)
                entries.append(_entry("done", row, match))
            else:
                state = "missed" if day < today.isoformat() else "planned"
                entries.append(_entry(state, row, None))
        entries.extend(_entry("extra", None, a) for a in remaining)
        out[day] = entries
    return out


def _session_name(row: dict) -> str:
    return _kind_title(row["type"]) if row["kind"] == "run" else row["type"].capitalize()


def day_verdict(entries: list[dict]) -> str:
    planned = [e["title"] for e in entries if e["plan"]]
    return " + ".join(planned) if planned else "Rest"


def next_session(plan: Optional[dict], today: date) -> Optional[dict]:
    rows = sorted(
        (r for r in _planned(plan) if r["date"] > today.isoformat()),
        key=lambda r: (r["date"], r["kind"] != "run"),
    )
    if not rows:
        return None
    day = rows[0]["date"]
    same = [r for r in rows if r["date"] == day]
    times = [r["plan"].get("time_of_day") for r in same if r["plan"].get("time_of_day")]
    return {"label": " + ".join(_session_name(r) for r in same), "date": day,
            "time": times[0] if times else None}
