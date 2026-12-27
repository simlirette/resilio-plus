"""App Profile ↔ coach profile (docs/design/hyrox-ui/scores/phase-2-profile.md).

The app is the source for the birthday (the age is worked out from it at every pull), longest session, training days,
place, injury and body weight (the newest ``body_weights`` row, with its day). ``pull_profile`` copies the app row
into the coach profile (an empty app field never erases a coach value; an empty injury means none). With no row yet it
creates one from the coach profile. ``push_profile_fields`` keeps ``resilio profile set --birth-date /
--max-session-minutes`` and the app in step.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import Any, Iterable, Optional

from resilio.schemas.profile import AthleteProfile, Weekday

WEEK = [d.value for d in Weekday]
MIN_SESSION, MAX_SESSION = 30, 180
COLS = "athlete_id,birth_date,train_days,max_session_min,training_place,injury,updated_at"


@dataclass
class PullResult:
    profile: AthleteProfile
    created: bool
    changes: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)


def _clip_session(v: Optional[int]) -> Optional[int]:
    return None if v is None else max(MIN_SESSION, min(MAX_SESSION, int(v)))


def age_on(birth: str, today: str) -> int:
    """Whole years on ``today`` (a 29 Feb birthday counts on 1 Mar in other years)."""
    b, t = date.fromisoformat(birth), date.fromisoformat(today)
    return t.year - b.year - ((t.month, t.day) < (b.month, b.day))


def first_row(profile: AthleteProfile, lifting_days: Iterable[str], athlete_id: str, now: str) -> dict[str, Any]:
    """The app row made from the coach profile: a day counts as "can train" when he can run or lift on it."""
    c = profile.constraints
    off_run = {d.value for d in (c.unavailable_run_days if c else [])}
    lift = {str(d).lower() for d in lifting_days}
    days = [d for d in WEEK if d not in off_run or d in lift]
    return {
        "athlete_id": athlete_id,
        "birth_date": profile.birth_date,
        "train_days": days,
        "max_session_min": _clip_session(c.max_time_per_session_minutes if c else None),
        "training_place": None,
        "injury": "",
        "updated_at": now,
    }


def merge_row(profile: AthleteProfile, row: dict[str, Any], today: str) -> tuple[AthleteProfile, list[str]]:
    """Copy the app row into the profile. Empty app fields keep the coach value; an empty injury clears it.
    The age is worked out from the birthday on ``today``."""
    p = profile.model_copy(deep=True)
    changes: list[str] = []

    def setf(obj: Any, name: str, value: Any, label: str) -> None:
        if getattr(obj, name) != value:
            setattr(obj, name, value)
            changes.append(label)

    if row.get("birth_date"):
        setf(p, "birth_date", str(row["birth_date"]), "birthday")
        setf(p, "age", age_on(str(row["birth_date"]), today), "age")
    if p.constraints is not None:
        if row.get("max_session_min") is not None:
            setf(p.constraints, "max_time_per_session_minutes", int(row["max_session_min"]), "longest session")
        days = row.get("train_days")
        if days is not None:
            chosen = {str(d).lower() for d in days}
            setf(p.constraints, "app_rest_days", [Weekday(d) for d in WEEK if d not in chosen], "rest days")
    if row.get("training_place") in ("gym", "hyrox"):
        setf(p, "training_place", row["training_place"], "place")
    injury = (row.get("injury") or "").strip()
    setf(p, "current_injury", injury or None, "injury")
    return p, changes


def merge_weight(profile: AthleteProfile, weight: Optional[dict[str, Any]]) -> tuple[AthleteProfile, list[str]]:
    """The newest app body weight (kg, with its day) into the profile; none in the app keeps the coach value."""
    if not weight or weight.get("kg") is None:
        return profile, []
    kg, day = round(float(weight["kg"]), 2), str(weight["day"])
    if (profile.body_weight_kg, profile.body_weight_day) == (kg, day):
        return profile, []
    return profile.model_copy(update={"body_weight_kg": kg, "body_weight_day": day}), ["body weight"]


def newest_weight(db: Any, athlete_id: str) -> Optional[dict[str, Any]]:
    rows = db.select("body_weights", {"select": "day,kg", "athlete_id": f"eq.{athlete_id}", "order": "day.desc", "limit": "1"})
    return rows[0] if rows else None


def pull_profile(db: Any, athlete_id: str, profile: AthleteProfile, lifting_days: Iterable[str], now: str) -> PullResult:
    """Read the app row; create it when missing, else merge it. Raises AppLinkError when the app can't be reached."""
    rows = db.select("athlete_profile", {"select": COLS, "athlete_id": f"eq.{athlete_id}"})
    weight = newest_weight(db, athlete_id)
    if not rows:
        row = first_row(profile, lifting_days, athlete_id, now)
        db.upsert("athlete_profile", [row], "athlete_id")
        weighed, changes = merge_weight(profile, weight)
        return PullResult(profile=weighed, created=True, changes=changes, notes=[
            "No profile in the app yet: created it from the coach profile (age, training days, longest session). "
            "The place is empty until the athlete sets it in the app."
        ])
    merged, changes = merge_row(profile, rows[0], now[:10])
    merged, more = merge_weight(merged, weight)
    return PullResult(profile=merged, created=False, changes=changes + more)


def push_profile_fields(db: Any, athlete_id: str, fields: dict[str, Any], now: str) -> None:
    """Upsert only the given columns of the app row (``birth_date``, ``max_session_min``)."""
    row: dict[str, Any] = {"athlete_id": athlete_id}
    if "birth_date" in fields:
        row["birth_date"] = fields["birth_date"]
    if "max_session_min" in fields:
        row["max_session_min"] = _clip_session(fields["max_session_min"])
    row["updated_at"] = now
    db.upsert("athlete_profile", [row], "athlete_id")
