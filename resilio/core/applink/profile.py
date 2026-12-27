"""App Profile ↔ coach profile (docs/design/hyrox-ui/scores/phase-2-profile.md).

The app is the source for age, longest session, training days, place and injury. ``pull_profile`` copies the app row
into the coach profile (an empty app field never erases a coach value; an empty injury means none). With no row yet it
creates one from the coach profile. ``push_profile_fields`` keeps ``resilio profile set --age / --max-session-minutes``
and the app in step.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Iterable, Optional

from resilio.schemas.profile import AthleteProfile, Weekday

WEEK = [d.value for d in Weekday]
MIN_SESSION, MAX_SESSION = 30, 180
COLS = "athlete_id,age,train_days,max_session_min,training_place,injury,updated_at"


@dataclass
class PullResult:
    profile: AthleteProfile
    created: bool
    changes: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)


def _clip_session(v: Optional[int]) -> Optional[int]:
    return None if v is None else max(MIN_SESSION, min(MAX_SESSION, int(v)))


def _age(v: Optional[int]) -> Optional[int]:
    return v if v is not None and 13 <= v <= 100 else None


def first_row(profile: AthleteProfile, lifting_days: Iterable[str], athlete_id: str, now: str) -> dict[str, Any]:
    """The app row made from the coach profile: a day counts as "can train" when he can run or lift on it."""
    c = profile.constraints
    off_run = {d.value for d in (c.unavailable_run_days if c else [])}
    lift = {str(d).lower() for d in lifting_days}
    days = [d for d in WEEK if d not in off_run or d in lift]
    return {
        "athlete_id": athlete_id,
        "age": _age(profile.age),
        "train_days": days,
        "max_session_min": _clip_session(c.max_time_per_session_minutes if c else None),
        "training_place": None,
        "injury": "",
        "updated_at": now,
    }


def merge_row(profile: AthleteProfile, row: dict[str, Any]) -> tuple[AthleteProfile, list[str]]:
    """Copy the app row into the profile. Empty app fields keep the coach value; an empty injury clears it."""
    p = profile.model_copy(deep=True)
    changes: list[str] = []

    def setf(obj: Any, name: str, value: Any, label: str) -> None:
        if getattr(obj, name) != value:
            setattr(obj, name, value)
            changes.append(label)

    if row.get("age") is not None:
        setf(p, "age", int(row["age"]), "age")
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


def pull_profile(db: Any, athlete_id: str, profile: AthleteProfile, lifting_days: Iterable[str], now: str) -> PullResult:
    """Read the app row; create it when missing, else merge it. Raises AppLinkError when the app can't be reached."""
    rows = db.select("athlete_profile", {"select": COLS, "athlete_id": f"eq.{athlete_id}"})
    if not rows:
        row = first_row(profile, lifting_days, athlete_id, now)
        db.upsert("athlete_profile", [row], "athlete_id")
        return PullResult(profile=profile, created=True, notes=[
            "No profile in the app yet: created it from the coach profile (age, training days, longest session). "
            "The place is empty until the athlete sets it in the app."
        ])
    merged, changes = merge_row(profile, rows[0])
    return PullResult(profile=merged, created=False, changes=changes)


def push_profile_fields(db: Any, athlete_id: str, fields: dict[str, Any], now: str) -> None:
    """Upsert only the given columns of the app row (``age``, ``max_session_min``)."""
    row: dict[str, Any] = {"athlete_id": athlete_id}
    if "age" in fields:
        row["age"] = _age(fields["age"])
    if "max_session_min" in fields:
        row["max_session_min"] = _clip_session(fields["max_session_min"])
    row["updated_at"] = now
    db.upsert("athlete_profile", [row], "athlete_id")
