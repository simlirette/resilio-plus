"""Sessions logged in the BASE app (or, before it, in Hevy) that Strava does not have → training load.

Fitness, fatigue and ACWR read ``data/activities``. A gym, HYROX or typed run session that only exists
in the app is written there as ``YYYY-MM-DD_<sport>_<HHMM>_app.yaml`` (``source: app`` or ``hevy``).

Every minute counts once: minutes Strava already covers are taken off, and a session Strava (almost)
covers is not written. Strava wins because it has the heart rate. The files are derived: they are
rebuilt at each sync from ``data/lifting/app_sessions.json`` (written by ``resilio lift sync``) and the
stored Hevy workouts, so a Strava upload that arrives late replaces the app's session.

A HYROX session from the watch is also in Strava (the watch uploads it), as a nameless workout. The Strava copy is
found by time and keeps its duration and heart rate; the watch gives the type and the effort (``app_session`` on the
activity keeps Strava's own values, so nothing is lost when the log changes). No copy: the session is written like
the others. A log marked ``test`` (trying the app or the watch, never a fitness test) counts for nothing, its Strava copy neither.

Times: Strava's ``start_time`` is the athlete's local clock (marked UTC), its ``created_at`` the real UTC start; the
app, the watch and Hevy store real UTC. The local clock of a moment comes from the athlete's zones
(``athletes.timezone`` + ``time_zones``), never from today's zone, so a move does not shift old sessions.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from itertools import combinations
from pathlib import Path
from typing import Optional
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ValidationError

from resilio.core.load import compute_load
from resilio.core.notes import analyze_activity
from resilio.core.paths import get_activities_dir
from resilio.core.planned import RUNS, planned_items
from resilio.core.repository import RepositoryIO
from resilio.schemas.activity import AppSessionLink, NormalizedActivity, SportType

APP_FILE_SUFFIX = "_app.yaml"
SESSIONS_FILE = "data/lifting/app_sessions.json"

MIN_REST_MINUTES = 5  # fewer uncovered minutes than this are a watch started late, not training
MIN_REST_SHARE = 0.25  # same, as a share of the session
COPY_MIN_OVERLAP = 0.5  # a watch session and its Strava copy share at least half of the longer one
SAME_RUN_TOLERANCE = 0.2  # typed run vs Strava run: distance or time within 20 %


class AppSession(BaseModel):
    id: str
    kind: str  # "strength" | "hyrox" | "run"
    title: str = ""
    day: date
    started_at: Optional[datetime] = None  # real UTC; None when the time is not known
    duration_seconds: int
    distance_km: Optional[float] = None
    rpe: Optional[int] = None
    sport: str
    source: str = "app"  # "app" | "hevy" | "watch"
    test: bool = False  # marked as an app test: counts for nothing
    run_share: Optional[float] = None  # HYROX: running minutes / (running + station) minutes, None = not known
    planned_intervals: Optional[bool] = None  # typed run: the plan had intervals


class AppNote(BaseModel):
    """What the athlete wrote (or the pain they ticked) on a session, done or missed."""

    day: date
    title: str = ""
    text: str = ""
    pain_areas: Optional[list[str]] = None  # None: no pain ticked


class RebuildResult(BaseModel):
    added: int = 0
    updated: int = 0
    removed: int = 0
    stored: int = 0  # sessions only in the app that now count
    in_strava: int = 0  # sessions Strava already covers
    earliest_changed: Optional[date] = None  # metrics must be recomputed from here


def is_app_activity_file(path: str | Path) -> bool:
    return Path(path).name.endswith(APP_FILE_SUFFIX)


def _utc(value) -> Optional[datetime]:
    if not value:
        return None
    dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


# ------------------------------------------------------------------ the athlete's clock


def _pc_zone(dt: datetime) -> datetime:
    return dt.astimezone()


def _local(dt: datetime, zones: Optional[dict]) -> datetime:
    """``dt`` on the athlete's clock at that moment; this computer's zone only when no zone is known."""
    if not zones or not zones.get("base"):
        return _pc_zone(dt)
    begun = [(_utc(c.get("from")), c.get("zone")) for c in zones.get("changes") or []]
    begun = sorted((c for c in begun if c[0] and c[0] <= dt), key=lambda c: c[0])
    return dt.astimezone(ZoneInfo(begun[-1][1] if begun else zones["base"]))


# ------------------------------------------------------------------ the sessions


def _hyrox_sport(payload: dict) -> str:
    done = {i.get("segment_type") for i in payload.get("items") or [] if i.get("done")}
    done |= {"run" if s.get("k") == "run" else "station" for s in payload.get("steps") or [] if s.get("k") not in ("rest", "rox")}
    return (SportType.HYROX_SIM if {"run", "station"} <= done else SportType.HYROX_STATION).value


def _run_share(payload: dict) -> Optional[float]:
    """Share of the running minutes: the watch's times, or the phone's when every run and station has one.
    None when both were done and the times are not known."""
    done = [("run" if s.get("k") == "run" else "station", s.get("s")) for s in payload.get("steps") or [] if s.get("k") not in ("rest", "rox")]
    done += [("run" if i.get("segment_type") == "run" else "station", i.get("duration_seconds")) for i in payload.get("items") or []
             if i.get("done") and not i.get("section") and i.get("segment_type") != "prep"]
    kinds = {k for k, _ in done}
    if not kinds:
        return None
    if len(kinds) == 1:
        return 1.0 if kinds == {"run"} else 0.0
    if not all(s for _, s in done):
        return None
    return round(sum(s for k, s in done if k == "run") / sum(s for _, s in done), 4)


def _from_plan(log: dict, s: AppSession, plan: dict[str, dict], before: Optional[AppSession]) -> AppSession:
    """What only the plan knows. A new plan replaces the file, so a value found once is kept."""
    from resilio.core.hyrox.prescription import planned_run_share
    from resilio.schemas.hyrox import HyroxSession

    planned = plan.get(log.get("planned_session_id") or "")
    if s.kind == "run":
        known = planned.get("workout_type") == "intervals" if planned else before and before.planned_intervals
        return s.model_copy(update={"planned_intervals": known or None})
    if s.kind != "hyrox" or s.run_share is not None or s.sport != SportType.HYROX_SIM.value:
        return s
    try:
        share = round(planned_run_share(HyroxSession.model_validate(planned)), 4) if planned else None
    except ValidationError:
        share = None
    return s.model_copy(update={"run_share": share if share is not None else before and before.run_share})


def session_from_log(log: dict) -> Optional[AppSession]:
    """A done app or watch log as a session; None when it is not one or has no duration (never guessed)."""
    kind = log.get("kind")
    if log.get("deleted") or log.get("status") != "done" or log.get("source") not in ("app", "watch"):
        return None
    if kind not in ("strength", "hyrox", "run"):
        return None
    payload = log.get("payload") or {}
    start, end = _utc(log.get("started_at")), _utc(log.get("ended_at"))
    seconds = payload.get("duration_seconds")
    if not seconds and kind != "run" and start and end:
        seconds = (end - start).total_seconds()
    if not seconds or seconds < 60:
        return None
    sport = {"strength": SportType.STRENGTH.value, "run": SportType.RUN.value}.get(kind) or _hyrox_sport(payload)
    return AppSession(
        id=log["id"], kind=kind, title=log.get("title") or "", day=date.fromisoformat(str(log["date"])[:10]),
        # a typed run is stamped when it was typed, not when it was run
        started_at=None if kind == "run" else start,
        duration_seconds=round(seconds), distance_km=payload.get("distance_km") if kind == "run" else None,
        rpe=log.get("rpe"), sport=sport, source=log["source"], test=payload.get("mark") == "test",
        run_share=_run_share(payload) if kind == "hyrox" else None,
    )


def note_from_log(log: dict) -> Optional[AppNote]:
    if log.get("deleted") or log.get("status") not in ("done", "missed"):
        return None
    text, pain = (log.get("notes") or "").strip(), (log.get("payload") or {}).get("pain")
    pain = [str(a) for a in pain] if isinstance(pain, list) else None
    if not text and pain is None:
        return None
    return AppNote(day=date.fromisoformat(str(log["date"])[:10]), title=log.get("title") or "", text=text, pain_areas=pain)


def _load_notes(repo: RepositoryIO) -> list[AppNote]:
    raw = repo.read_json(SESSIONS_FILE) if repo.file_exists(SESSIONS_FILE) else None
    return [AppNote.model_validate(n) for n in raw.get("notes") or []] if isinstance(raw, dict) else []


def app_notes_for(day: date, repo: RepositoryIO) -> list[AppNote]:
    return [n for n in _load_notes(repo) if n.day == day]


def _load_zones(repo: RepositoryIO) -> Optional[dict]:
    raw = repo.read_json(SESSIONS_FILE) if repo.file_exists(SESSIONS_FILE) else None
    return raw.get("zones") if isinstance(raw, dict) else None


def save_app_sessions(repo: RepositoryIO, logs: list[dict], zones: Optional[dict] = None) -> Optional[date]:
    """Keep the app's done sessions, the notes and the athlete's zones on disk, so a Strava sync can read them
    without the network. ``zones``: ``{"base": <IANA>, "changes": [{"from", "zone"}]}``; None keeps the known ones.

    Returns the first day whose notes changed (its readiness must be computed again)."""
    raw = repo.read_json(SESSIONS_FILE) if repo.file_exists(SESSIONS_FILE) else None
    known = {s["id"]: AppSession.model_validate(s) for s in raw.get("sessions") or []} if isinstance(raw, dict) else {}
    plan = {x["id"]: x for group in ("workouts", "hyrox_sessions") for x in planned_items(repo, group) if x.get("id")}
    sessions = [_from_plan(log, s, plan, known.get(s.id)) for log in logs if (s := session_from_log(log)) is not None]
    notes = sorted((n for n in map(note_from_log, logs) if n is not None), key=lambda n: (n.day, n.title, n.text))
    before = _load_notes(repo)
    error = repo.write_json(SESSIONS_FILE, {
        "sessions": [s.model_dump(mode="json") for s in sessions], "notes": [n.model_dump(mode="json") for n in notes],
        "zones": zones or _load_zones(repo)})
    if error is not None:
        raise OSError(f"could not write {SESSIONS_FILE}: {error.message}")
    return min((n.day for n in before + notes if (n in before) != (n in notes)), default=None)


def _load_sessions(repo: RepositoryIO, strava: list[NormalizedActivity], zones: Optional[dict]) -> list[AppSession]:
    from resilio.core.lifting.store import LiftingStore, is_app_workout_id

    raw = repo.read_json(SESSIONS_FILE) if repo.file_exists(SESSIONS_FILE) else None
    out = [AppSession.model_validate(s) for s in raw["sessions"]] if isinstance(raw, dict) else []
    copies: list[tuple[datetime, timedelta]] = []
    hevy = []
    for w in LiftingStore(repo.resolve_path("data/lifting")).load_workouts():
        from_app = is_app_workout_id(w.id)
        if from_app and isinstance(raw, dict):
            continue
        seconds = w.duration_seconds or ((w.end_time - w.start_time).total_seconds() if w.end_time else 0)
        if seconds < 60:
            continue
        start = _utc(w.start_time)
        s = AppSession(
            id=w.id, kind=w.kind or "strength", title=w.title, day=_local(start, zones).date(), started_at=start,
            duration_seconds=round(seconds), rpe=round(w.rpe) if w.rpe else None,
            sport=SportType.HYROX_STATION.value if w.kind == "hyrox" else SportType.STRENGTH.value,
            source="app" if from_app else "hevy",
        )
        out.append(s)
        if not from_app:
            hevy.append(s)
            offset = _strava_copy_offset(s, strava)
            if offset is not None:
                copies.append((start, offset))
    # Old Hevy sessions may come from another time zone than this computer's: use the clock of the
    # nearest session that Hevy also sent to Strava.
    for s in hevy:
        if copies:
            offset = min(copies, key=lambda c: abs(c[0] - s.started_at))[1]
            s.started_at = s.started_at.astimezone(timezone(offset))
            s.day = s.started_at.date()
    return out


def _strava_copy_offset(s: AppSession, strava: list[NormalizedActivity]) -> Optional[timedelta]:
    """Local time minus UTC, when Strava holds Hevy's own copy (same title, same second, whole hours apart)."""
    for a in strava:
        if not a.start_time or a.name.strip() != s.title.strip():
            continue
        diff = (_clock(a.start_time) - _clock(s.started_at.astimezone(timezone.utc))).total_seconds()
        hours = round(diff / 3600)
        if -12 <= hours <= 14 and abs(diff - hours * 3600) <= 5:
            return timedelta(hours=hours)
    return None


# ------------------------------------------------------------------ once, not twice


def _clock(dt: datetime) -> datetime:
    return dt.replace(tzinfo=None)


def _local_start(s: AppSession, zones: Optional[dict]) -> Optional[datetime]:
    if s.started_at is None:
        return None
    return _clock(s.started_at if s.source == "hevy" and s.started_at.utcoffset() else _local(s.started_at, zones))


def _close(a: Optional[float], b: Optional[float]) -> bool:
    return bool(a and b) and abs(a - b) <= SAME_RUN_TOLERANCE * max(a, b)


def _same_day_match(s: AppSession, others: list[NormalizedActivity]) -> bool:
    """Without a trusted start time: same day, same sport, about the same distance or time.

    One activity or several together: a watch may save the warm-up and the run apart.
    """
    same = [a for a in others if a.date == s.day and (a.sport_type in RUNS) == (s.sport in RUNS)][:6]
    for n in range(1, len(same) + 1):
        for parts in combinations(same, n):
            if _close(sum(a.duration_seconds for a in parts), s.duration_seconds):
                return True
            if _close(sum(a.distance_km or 0 for a in parts), s.distance_km):
                return True
    return False


def _uncovered_minutes(start: datetime, minutes: float, others: list[NormalizedActivity]) -> float:
    end = start + timedelta(minutes=minutes)
    spans = sorted(
        (max(start, _clock(a.start_time)), min(end, _clock(a.start_time) + timedelta(seconds=a.duration_seconds)))
        for a in others if a.start_time
    )
    covered, cursor = 0.0, start
    for lo, hi in spans:
        lo = max(lo, cursor)
        if hi > lo:
            covered += (hi - lo).total_seconds() / 60
            cursor = hi
    return minutes - covered


def _strava_copy(s: AppSession, others: list[NormalizedActivity], zones: Optional[dict]) -> Optional[NormalizedActivity]:
    """The watch's own upload of ``s``: the activity that shares most of its time, at least half of the longer one."""
    if s.source != "watch" or s.started_at is None:
        return None
    best, best_share = None, COPY_MIN_OVERLAP
    clock = _clock(s.started_at.astimezone(timezone.utc))
    for a in others:
        if a.source != "strava" or not a.start_time or a.duration_seconds <= 0:
            continue
        gaps = [abs((_clock(_utc(a.created_at)) - clock).total_seconds())]
        if _clock(a.created_at) == _clock(a.start_time):  # the real start is not known: compare the local clocks
            gaps.append(abs((_clock(a.start_time) - _clock(_local(s.started_at, zones))).total_seconds()))
        # equal lengths that start `gap` apart share (length - gap); for others this is the cautious side
        share = (min(s.duration_seconds, a.duration_seconds) - min(gaps)) / max(s.duration_seconds, a.duration_seconds)
        if share >= best_share:
            best, best_share = a, share
    return best


def _own_values(a: NormalizedActivity) -> NormalizedActivity:
    """``a`` as Strava gave it, without what a watch session changed."""
    if a.app_session is None:
        return a
    link = a.app_session
    return a.model_copy(update={"sport_type": link.sport_type, "perceived_exertion": link.perceived_exertion,
                                "calculated": link.calculated, "app_session": None, "run_share": None})


def _with_session(a: NormalizedActivity, s: AppSession, repo: RepositoryIO, profile) -> NormalizedActivity:
    """Strava's activity with the type and effort of the watch session it is a copy of. A test has no load."""
    out = a.model_copy(update={
        "sport_type": s.sport, "perceived_exertion": s.rpe or a.perceived_exertion, "run_share": s.run_share,
        "app_session": AppSessionLink(id=s.id, sport_type=a.sport_type, perceived_exertion=a.perceived_exertion, calculated=a.calculated),
    })
    named = out.model_copy(update={"name": s.title or a.name})  # the load looks at the title: same load with or without a copy
    out.calculated = _load_of(named, s.rpe, repo, profile)
    if s.test:
        out.calculated = out.calculated.model_copy(update={"base_effort_au": 0.0, "systemic_load_au": 0.0, "lower_body_load_au": 0.0})
    return out


def _load_of(a: NormalizedActivity, rpe: Optional[int], repo: RepositoryIO, profile):
    from resilio.core.workflows import select_best_rpe_estimate

    rpe = rpe or select_best_rpe_estimate(analyze_activity(a, profile).rpe_estimates)
    return compute_load(a, min(10, max(1, rpe)), repo)


def _to_activity(
    s: AppSession, others: list[NormalizedActivity], repo: RepositoryIO, profile, zones: Optional[dict],
) -> Optional[NormalizedActivity]:
    """The part of the session nobody else recorded, with its load; None when it is already there."""
    start, minutes = _local_start(s, zones), s.duration_seconds / 60
    if start is None:
        if _same_day_match(s, others):
            return None
        rest = minutes
    else:
        if _same_day_match(s, [a for a in others if not a.start_time]):
            return None
        rest = _uncovered_minutes(start, minutes, others)
        if rest < minutes and rest < max(MIN_REST_MINUTES, MIN_REST_SHARE * minutes):
            return None
    stamp = (start or datetime.combine(s.day, datetime.min.time())).replace(tzinfo=timezone.utc)
    seconds = round(rest * 60)
    activity = NormalizedActivity(
        id=f"{s.source}_{s.id}", source="hevy" if s.source == "hevy" else "app", sport_type=s.sport, name=s.title or s.kind.capitalize(), date=s.day,
        start_time=stamp if start else None, duration_minutes=max(1, round(rest)), duration_seconds=seconds,
        distance_km=s.distance_km, distance_meters=s.distance_km * 1000 if s.distance_km else None,
        perceived_exertion=s.rpe, created_at=stamp, updated_at=stamp, run_share=s.run_share, planned_intervals=s.planned_intervals,
    )
    activity.calculated = _load_of(activity, s.rpe, repo, profile)
    return activity


def _file_of(a: NormalizedActivity) -> str:
    hhmm = a.start_time.strftime("%H%M") if a.start_time else "0000"
    # the id keeps two sessions of the same minute apart
    tail = a.id[-8:].replace("_", "-")
    return f"{get_activities_dir()}/{a.date:%Y-%m}/{a.date}_{str(a.sport_type).replace('_', '')}_{hhmm}_{tail}{APP_FILE_SUFFIX}"


def rebuild_app_activities(repo: RepositoryIO) -> RebuildResult:
    """Make the app's activity files match the stored sessions and today's Strava activities."""
    from resilio.core.profile import ProfileService

    result = RebuildResult()
    recorded: list[NormalizedActivity] = []
    existing: dict[Path, Optional[NormalizedActivity]] = {}
    on_disk: dict[str, tuple[Path, NormalizedActivity]] = {}
    for path in repo.list_files(f"{get_activities_dir()}/**/*.yaml"):
        a = repo.read_yaml(path, NormalizedActivity)
        a = a if isinstance(a, NormalizedActivity) else None
        if is_app_activity_file(path):
            existing[Path(path)] = a
        elif a is not None:
            recorded.append(_own_values(a))
            on_disk[a.id] = (Path(path), a)

    zones = _load_zones(repo)
    sessions = _load_sessions(repo, recorded, zones)
    if not sessions and not existing and not any(a.app_session for _, a in on_disk.values()):
        return result
    profile = ProfileService(repo).load_profile()
    by_day: dict[date, list[NormalizedActivity]] = {}
    for a in recorded:
        by_day.setdefault(a.date, []).append(a)

    linked: dict[str, NormalizedActivity] = {}
    sessions.sort(key=lambda x: (x.day, x.started_at is None, x.id))
    alone = []
    for s in sessions:
        near = [a for i in (-1, 0, 1) for a in by_day.get(s.day + timedelta(days=i), []) if a.id not in linked]
        copy = _strava_copy(s, near, zones)
        if copy is not None:
            linked[copy.id] = _with_session(copy, s, repo, profile)
            result.in_strava += 1
        elif not s.test:
            alone.append(s)

    wanted: dict[Path, NormalizedActivity] = {}
    for s in alone:
        near = [a for i in (-1, 0, 1) for a in by_day.get(s.day + timedelta(days=i), [])]
        a = _to_activity(s, near, repo, profile, zones)
        if a is None:
            result.in_strava += 1
            continue
        by_day.setdefault(a.date, []).append(a)  # the same session in Hevy and in the app also counts once
        wanted[repo.resolve_path(_file_of(a))] = a

    changed: list[date] = []
    for a in recorded:
        path, old = on_disk[a.id]
        new = linked.get(a.id, a)
        if old.model_dump(mode="json") != new.model_dump(mode="json"):
            error = repo.write_yaml(str(path), new)
            if error is not None:
                raise OSError(f"could not write {path.name}: {error.message}")
            result.updated += 1
            changed.append(new.date)
    for path, a in wanted.items():
        old = existing.get(path)
        if old is not None and old.model_dump(mode="json") == a.model_dump(mode="json"):
            continue
        error = repo.write_yaml(str(path.relative_to(repo.repo_root)), a)
        if error is not None:
            raise OSError(f"could not write {path.name}: {error.message}")
        result.updated += path in existing
        result.added += path not in existing
        changed.append(a.date)
    for path in existing.keys() - wanted.keys():
        path.unlink()
        result.removed += 1
        changed.append(date.fromisoformat(path.name[:10]))
    result.stored = len(wanted)
    result.earliest_changed = min(changed) if changed else None
    return result
