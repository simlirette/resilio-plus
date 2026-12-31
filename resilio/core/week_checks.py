"""Checks of a planned week before it is saved: runs against the macro plan and against what was really run.

A *stop* means the week is not saved: it is a mistake, or not what the athlete approved. A *warning* means the week is
saved and the coach tells the athlete. The load jump (ACWR) and readiness only ever warn (athlete's decision).
In chat the athlete can say "do it anyway" for one stop: ``stop_id`` names it, and the reason is saved with the week.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Iterable, Optional

from resilio.core.availability import WEEK

OVER_PLAN_PCT, OVER_PLAN_KM = 10.0, 3.0  # stop only above both
UNDER_PLAN_PCT = 10.0
KM_NOISE = 0.5  # the tolerance of the sum check: not worth a warning
LONGER_RUN_FACTOR = 1.10  # vs the longest run of the last 30 days
MAX_RUN_MINUTES = 150
STEP_UP_FACTOR = 1.3  # vs the average week of the last 28 days; the caution line of the load jump (ACWR)
ACWR_CAUTION = 1.3
LOW_READINESS = 40
HARD_TYPES = {"tempo", "intervals", "fartlek", "race"}
HARD_RPE = 7

GROUPS = {"workouts": "run", "strength_sessions": "gym", "hyrox_sessions": "HYROX"}


@dataclass
class RunFacts:
    """What the week is compared with. None = unknown: that check is left out."""

    plan_km: Optional[float] = None
    max_hard_runs: Optional[int] = None
    race_date: Optional[date] = None
    vdot: Optional[float] = None
    days_off: list[str] = field(default_factory=list)  # weekday names
    hard_days_before: list[date] = field(default_factory=list)  # hard runs in the saved week before
    longest_recent_km: Optional[float] = None  # last 30 days
    recent_week_km: Optional[float] = None  # average week, last 28 days
    acwr: Optional[float] = None
    readiness: Optional[float] = None
    missed_hyrox: list[str] = field(default_factory=list)


def stop_id(message: str) -> str:
    """Short name of one stop. It changes with the text, so an accepted stop never covers another week."""
    return hashlib.sha256(message.encode("utf-8")).hexdigest()[:6]


def file_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def is_hard_run(w: dict) -> bool:
    if w.get("workout_type") in (None, "rest", "strides"):
        return False
    return w["workout_type"] in HARD_TYPES or float(w.get("target_rpe") or 0) >= HARD_RPE


def _day(w: dict) -> date:
    return date.fromisoformat(str(w["date"])[:10])


def _seconds(pace: Any) -> Optional[int]:
    parts = str(pace or "").strip().split(":")
    try:
        return int(parts[0]) * 60 + int(parts[1])
    except (ValueError, IndexError):
        return None


def _fastest_pace(w: dict) -> Optional[int]:
    """Fast end of the planned pace, seconds per km."""
    texts = [*str(w.get("pace_range") or "").split("-"), w.get("pace_range_min_km"), w.get("pace_range_max_km")]
    return min((s for s in map(_seconds, texts) if s), default=None)


def _clock(seconds: int) -> str:
    return f"{seconds // 60}:{seconds % 60:02d}"


def _longest_streak(days: Iterable[date]) -> list[date]:
    best: list[date] = []
    streak: list[date] = []
    for d in sorted(set(days)):
        streak = streak + [d] if streak and (d - streak[-1]).days == 1 else [d]
        if len(streak) > len(best):
            best = streak
    return best


def check_runs(week: dict, facts: RunFacts) -> tuple[list[str], list[str]]:
    """(stops, warnings) for the runs of one week JSON."""
    from resilio.core.hyrox.prescription import run_minutes

    stops: list[str] = []
    warnings: list[str] = []
    runs = [w for w in week.get("workouts") or [] if w.get("workout_type") not in (None, "rest")]
    km = round(sum(float(w.get("distance_km") or 0) for w in runs), 1)

    if facts.plan_km is not None:
        over = round(km - facts.plan_km, 1)
        pct = f" ({over / facts.plan_km:+.0%})" if facts.plan_km else ""
        text = f"{km:g} km, the plan's week is {facts.plan_km:g} km{pct}"
        if over > OVER_PLAN_KM and over > facts.plan_km * OVER_PLAN_PCT / 100:
            stops.append(f"Too many km above the plan: {text}")
        elif over > KM_NOISE:
            warnings.append(f"More km than the plan's week: {text}")
        elif facts.plan_km and -over > facts.plan_km * UNDER_PLAN_PCT / 100:
            warnings.append(f"Fewer km than the plan's week: {text}")

    hard = [w for w in runs if is_hard_run(w)]
    extra = [w for w in hard if w["workout_type"] != "long_run"
             and not (w["workout_type"] == "race" and _day(w) == facts.race_date)]
    if facts.max_hard_runs is not None and len(extra) > facts.max_hard_runs:
        stops.append(f"{len(extra)} hard runs ({', '.join(w['workout_type'] for w in extra)}); "
                     f"the plan allows {facts.max_hard_runs} this week")

    hard_days = {_day(w) for w in hard}
    streak = _longest_streak([*hard_days, *facts.hard_days_before])
    if len(streak) >= 2 and streak[-1] in hard_days:  # a streak that ended last week is history
        text = f"{len(streak)} hard running days in a row ({streak[0]} to {streak[-1]})"
        (stops if len(streak) >= 3 else warnings).append(text)

    if facts.vdot:
        from resilio.core.vdot.calculator import calculate_training_paces

        paces = calculate_training_paces(int(round(facts.vdot)))
        easy_fast, marathon_slow = min(paces.easy_pace_range), max(paces.marathon_pace_range)
        for w in runs:
            pace = _fastest_pace(w) if w["workout_type"] == "easy" else None
            if pace is None:
                continue
            if pace <= marathon_slow:
                stops.append(f"{_day(w)}: easy run at {_clock(pace)}/km is marathon pace or faster "
                             f"(marathon pace starts at {_clock(marathon_slow)}/km)")
            elif pace < easy_fast:
                warnings.append(f"{_day(w)}: easy run at {_clock(pace)}/km is faster than the easy zone "
                                f"(from {_clock(easy_fast)}/km)")

    by_date: dict[date, int] = {}
    for w in runs:
        d = _day(w)
        by_date[d] = by_date.get(d, 0) + 1
        if WEEK[d.weekday()] in facts.days_off and by_date[d] == 1:
            stops.append(f"{d}: run on a {WEEK[d.weekday()].capitalize()}, a day off for running in the profile")
    stops.extend(f"{d}: {n} runs on one date" for d, n in sorted(by_date.items()) if n > 1)

    longest = max(runs, key=lambda w: float(w.get("distance_km") or 0), default=None)
    if longest is not None and facts.longest_recent_km is not None:
        far = float(longest.get("distance_km") or 0)
        if not facts.longest_recent_km:
            warnings.append(f"No run in the last 30 days: nothing to compare the {far:g} km run with")
        elif far > facts.longest_recent_km * LONGER_RUN_FACTOR + 0.05:
            warnings.append(f"{_day(longest)}: {far:g} km is {far / facts.longest_recent_km - 1:.0%} longer than the "
                            f"longest run of the last 30 days ({facts.longest_recent_km:g} km)")
    for w in runs:
        if run_minutes(w) > MAX_RUN_MINUTES:
            warnings.append(f"{_day(w)}: run of about {run_minutes(w):.0f} min, longer than 2 h 30")
    if facts.recent_week_km and km > facts.recent_week_km * STEP_UP_FACTOR and km - facts.recent_week_km > OVER_PLAN_KM:
        warnings.append(f"Big step up: {km:g} km, you really ran {facts.recent_week_km:g} km a week in the last 4 weeks")

    if facts.acwr is not None and facts.acwr > ACWR_CAUTION:
        warnings.append(f"Load jump: ACWR is {facts.acwr:.2f} (caution above {ACWR_CAUTION})")
    if facts.readiness is not None and facts.readiness < LOW_READINESS:
        warnings.append(f"Readiness is low today: {facts.readiness:.0f} out of 100")
    if facts.missed_hyrox:
        warnings.append(f"HYROX sessions missed last week: {', '.join(facts.missed_hyrox)}")
    return stops, warnings


# ------------------------------------------------------------------ saved week = approved week


def _plain(group: str, item: Any) -> Any:
    """What the file really says about a session, in the plan's own form (no unknown, default or derived fields)."""
    from resilio.schemas.hyrox import HyroxSession
    from resilio.schemas.plan import StrengthSession, WorkoutPrescription

    model = {"workouts": WorkoutPrescription, "strength_sessions": StrengthSession, "hyrox_sessions": HyroxSession}[group]
    raw = json.loads(json.dumps(item, default=str))
    try:
        data = model.model_validate({"week_number": 1, **raw}).model_dump(mode="json", exclude_unset=True)
        return {k: v for k, v in data.items() if k in raw}
    except ValueError:
        return raw


def _differs(want: Any, got: Any) -> bool:
    if isinstance(want, dict) and isinstance(got, dict):
        return any(_differs(v, got.get(k)) for k, v in want.items())
    if isinstance(want, list) and isinstance(got, list):
        return len(want) != len(got) or any(_differs(a, b) for a, b in zip(want, got))
    return want not in (None, [], {}) and want != got


def same_sessions(approved: dict, saved: dict) -> list[str]:
    """Differences between an approved week JSON and the saved week; empty when they hold the same sessions.

    Fields the coach fills at save time (heart rate, ids) don't count. A list the file leaves out isn't compared:
    the saved sessions stay and ``silent_groups`` warned about it."""
    out: list[str] = []
    for group, name in GROUPS.items():
        if approved.get(group) is None:
            continue
        want = sorted((_plain(group, x) for x in approved[group]), key=lambda x: str(x.get("date")))
        got = sorted(json.loads(json.dumps(saved.get(group) or [], default=str)), key=lambda x: str(x.get("date")))
        if len(want) != len(got):
            out.append(f"{len(got)} {name} sessions saved, {len(want)} approved")
            continue
        for a, b in zip(want, got):
            if _differs(a, b):
                out.append(f"{name} session of {a.get('date')} is not the approved one")
    return out


def silent_groups(week: dict, saved: dict) -> dict[str, str]:
    """Gym / HYROX lists the file leaves out while the saved week has some: {list name: warning}."""
    out = {}
    for group in ("strength_sessions", "hyrox_sessions"):
        kept = saved.get(group) or []
        if week.get(group) is None and kept:
            out[group] = (f"The file says nothing about {GROUPS[group]} sessions: the {len(kept)} saved ones stay. "
                          f"To remove them, write \"{group}\": []")
    return out
