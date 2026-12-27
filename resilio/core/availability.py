"""Training days: the coach's own choices narrowed by the app's Profile.

``constraints.app_rest_days`` (from ``resilio app profile pull``) are the days the athlete can't train at all. They
are an outer limit: ``unavailable_run_days``, ``gym_days`` and ``optional_days`` keep the coach's finer choices and are
never overwritten. Read the effective days through these helpers wherever those fields are used.
"""

from __future__ import annotations

from typing import Any, Iterable, Optional

from resilio.schemas.profile import Weekday

WEEK = [d.value for d in Weekday]


def _day(x: Any) -> str:
    return str(getattr(x, "value", x)).strip().lower()


def effective_run_days_off(constraints: Any) -> list[Weekday]:
    """``unavailable_run_days`` ∪ ``app_rest_days``, in week order."""
    if constraints is None:
        return []
    off = {_day(d) for d in (getattr(constraints, "unavailable_run_days", None) or [])}
    off |= {_day(d) for d in (getattr(constraints, "app_rest_days", None) or [])}
    return [Weekday(d) for d in WEEK if d in off]


def effective_gym_days(days: Iterable[Any], app_rest_days: Iterable[Any]) -> list[str]:
    """``gym_days`` (or ``optional_days``) − ``app_rest_days``, order kept."""
    rest = {_day(d) for d in app_rest_days or []}
    return [_day(d) for d in days if _day(d) not in rest]


def days_problem(profile: Any) -> Optional[str]:
    """A sentence when the effective days can't hold the minimum run days; None when they can."""
    c = getattr(profile, "constraints", None)
    if c is None:
        return None
    off = effective_run_days_off(c)
    left = 7 - len(off)
    need = int(getattr(c, "min_run_days_per_week", 0) or 0)
    if left >= need:
        return None
    names = ", ".join(d.value.capitalize() for d in off)
    return (f"Only {left} run day{'' if left == 1 else 's'} left in the week, but the plan needs at least {need}. "
            f"Days off: {names}.")
