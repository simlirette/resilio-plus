"""Deterministic guard for the unattended weekly plan run.

The headless coach (claude -p) designs next week. Everything that decides
whether a plan may be applied lives here, in code, so a model mistake can
never widen the standing approval:

    precheck  sync Strava + lifting (HYROX app; Hevy only when enabled), check
              Google auth (only when Google Calendar is on), snapshot the plan, read the app's missed / flagged
              sessions and notes, evaluate every stop condition
              -> <run_dir>/context.json
    check     verify a generated week JSON against the standing-approval
              limits (macro unchanged, volume +-10 %, intensity not raised,
              loads from the tools, validate-week clean) -> check.json
    approve   re-run check, then record the approval with the standing note
              (live runs only; the coach has no direct approve permission)
    finalize  audit the plan against the snapshot (roll back on any drift),
              push the week to the HYROX app, and write
              data/plans/auto_runs/<date>[.dry-run].md (+ calendar sync and a
              "review" event when Google Calendar is on). A blocked week stays
              empty and the app says so on Today

Run with the coach CLI's interpreter: poetry run python scripts/automation/weekly_gate.py ...
Secrets are never read or printed here; the CLI reads HEVY_API_KEY etc. itself.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Optional

import yaml

REPO = Path(__file__).resolve().parents[2]
PLAN_PATH = REPO / "data" / "plans" / "current_plan.yaml"
APPROVALS_PATH = REPO / "data" / "state" / "approvals.json"
AUTO_RUNS = REPO / "data" / "plans" / "auto_runs"

STANDING_NOTE = "standing approval – automated run"
VOLUME_TOLERANCE = 0.10
SYSTEMIC_TOLERANCE = 0.10
ACWR_LIMIT = 1.5  # above: a note for the coach, never a stop (athlete's decision 2026-12-31)
MISSED_LIMIT = 0.5
QUALITY_TYPES = {"tempo", "intervals", "fartlek", "race", "strides"}
HINT_TYPE_MAP = {"strides_only": "strides", "threshold": "tempo", "vo2max": "intervals"}
MACRO_PLAN_KEYS = (
    "goal",
    "start_date",
    "end_date",
    "total_weeks",
    "phases",
    "lifting_blocks",
    "hyrox_blocks",
    "starting_volume_km",
    "peak_volume_km",
    "baseline_vdot",
    "conflict_policy",
    "constraints_applied",
)
FROZEN_WEEK_KEYS = ("week_number", "phase", "start_date", "end_date", "is_recovery_week")
HEALTH_PATTERN = re.compile(
    r"\b(injur\w*|pain\w*|hurt\w*|sore\w*|aches?|aching|sick\w*|ill|illness|fever\w*|flu|"
    r"covid\w*|strain\w*|sprain\w*|tendin\w*|tendon\w*|shin ?splints?|niggle\w*|"
    r"blessure\w*|blessé\w*|douleur\w*|malade\w*|maladie|fièvre|grippe|"
    r"tendinite|entorse|courbatur\w*)\b",
    re.IGNORECASE,
)
INJURY_MEMORY_TYPES = {"injury", "illness", "health"}
HISTORY_MEMORY_TYPES = {"injury_history"}


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------


def _resilio_exe() -> list[str]:
    """The coach CLI through this interpreter (the venv's console script is not a .exe on Windows)."""
    return [sys.executable, "-c", "import sys; from resilio.cli import app; sys.exit(app())"]


def run_cli(args: list[str], timeout: int = 900, env: Optional[dict[str, str]] = None) -> dict[str, Any]:
    """Run a resilio CLI command and return {rc, ok, message, data, error_type}.

    ``env``: extra environment variables for this one command (e.g. a staging app login)."""
    try:
        proc = subprocess.run(
            _resilio_exe() + args,
            cwd=REPO,
            env={**os.environ, **env} if env else None,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
        )
    except subprocess.TimeoutExpired:
        return {"rc": -1, "ok": False, "message": f"timed out after {timeout}s", "data": None}
    except OSError as exc:
        return {"rc": -1, "ok": False, "message": f"could not start the CLI: {exc}", "data": None}
    envelope: Optional[dict] = None
    out = proc.stdout.strip()
    start = out.find("{")
    if start != -1:
        try:
            envelope = json.loads(out[start:])
        except json.JSONDecodeError:
            envelope = None
    if envelope is None:
        tail = (proc.stderr or out).strip().splitlines()[-3:]
        return {
            "rc": proc.returncode,
            "ok": False,
            "message": " | ".join(tail) or "no JSON output",
            "data": None,
        }
    # Most commands use the {"ok": ...} envelope; validate-week prints {"success": ...}.
    flag = envelope["ok"] if "ok" in envelope else envelope.get("success")
    return {
        "rc": proc.returncode,
        "ok": bool(flag) and proc.returncode == 0,
        "message": envelope.get("message", ""),
        "error_type": envelope.get("error_type"),
        "data": envelope.get("data"),
    }


def load_yaml(path: Path) -> dict:
    with open(path, encoding="utf-8") as fh:
        return yaml.safe_load(fh) or {}


def read_json(path: Path) -> Optional[dict]:
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False, default=str), encoding="utf-8")


def sha256(path: Path) -> Optional[str]:
    if not path.exists():
        return None
    return hashlib.sha256(path.read_bytes()).hexdigest()


def norm(value: Any) -> Any:
    """Normalise YAML/JSON values (dates -> ISO strings) for equality checks."""
    return json.loads(json.dumps(value, default=str, sort_keys=True))


def find_week(plan: dict, start: date) -> Optional[dict]:
    for week in plan.get("weeks") or []:
        if str(week.get("start_date")) == start.isoformat():
            return week
    return None


def macro_km(week: dict) -> float:
    """The macro plan's km of a week, also after a saved week changed its target."""
    changed = week.get("macro_volume_km")
    return float((week.get("target_volume_km") if changed is None else changed) or 0)


def target_monday(run_date: date) -> date:
    """Monday of the week to plan: tomorrow on a Sunday, today on a Monday."""
    return run_date + timedelta(days=(7 - run_date.weekday()) % 7)


NEGATORS = r"(?:no|not|never|without|zero|none|nothing|aucune?|sans|pas\s+de|n't)"
_NEGATED_BEFORE = re.compile(NEGATORS + r"(?:\s+(?:any|real|more|much|major|[a-z]+ly))?\s*$", re.IGNORECASE)
_FREE_AFTER = re.compile(r"[\s-]+(?:free|libre)\b", re.IGNORECASE)


WEEK_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]


def profile_blockers(profile: dict[str, Any]) -> list[str]:
    """Stops from the athlete's app Profile (pulled into profile.yaml): an injury, whatever the words; a HYROX goal
    with a normal gym; too few days for the minimum run days (same rule as resilio.core.availability)."""
    out: list[str] = []
    injury = str(profile.get("current_injury") or "").strip()
    if injury:
        out.append(f"You reported an injury ({injury}). Plan this week with your coach in chat.")
    goal = profile.get("goal") or {}
    if str(goal.get("type") or "") == "hyrox" and profile.get("training_place") == "gym":
        out.append("Your plan needs HYROX equipment, but your profile says Normal gym.")
    c = profile.get("constraints") or {}
    off = {str(d).lower() for d in (c.get("unavailable_run_days") or [])} | {str(d).lower() for d in (c.get("app_rest_days") or [])}
    left, need = 7 - len(off), int(c.get("min_run_days_per_week") or 0)
    if left < need:
        names = ", ".join(d.capitalize() for d in WEEK_DAYS if d in off)
        out.append(f"Only {left} run day{'' if left == 1 else 's'} left in the week, but the plan needs at least {need}. "
                   f"Days off: {names}.")
    return out


def health_hits(text: str) -> list[str]:
    """Health words in a note that are *reported*: "no pain", "without pain", "pain-free" do not count."""
    text = text or ""
    hits: set[str] = set()
    for m in HEALTH_PATTERN.finditer(text):
        if _NEGATED_BEFORE.search(text[max(0, m.start() - 24):m.start()]):
            continue
        if _FREE_AFTER.match(text, m.end()):
            continue
        hits.add(m.group(0).lower())
    return sorted(hits)


def strip_hevy_log(description: str) -> str:
    """Keep only free text from a Hevy-generated description (quoted exercise notes)."""
    if not description.startswith("Logged with hevyapp.com"):
        return description
    return "\n".join(line for line in description.splitlines() if line.strip().startswith('"'))


def run_dir_for(run_date: date, mode: str) -> Path:
    suffix = ".dry-run" if mode == "dry" else ""
    return AUTO_RUNS / f"{run_date.isoformat()}{suffix}"


def report_path_for(run_date: date, mode: str) -> Path:
    suffix = ".dry-run" if mode == "dry" else ""
    return AUTO_RUNS / f"{run_date.isoformat()}{suffix}.md"


# ---------------------------------------------------------------------------
# precheck
# ---------------------------------------------------------------------------


def google_enabled() -> bool:
    """Google Calendar is optional and off by default (settings google_calendar.enabled)."""
    from resilio.core.config import google_calendar_enabled

    return google_calendar_enabled(REPO)


def google_auth_check() -> dict[str, Any]:
    try:
        from resilio.core.config import ConfigError, load_config
        from resilio.core.google_calendar import GoogleCalendarClient

        cfg = load_config(REPO)
        if isinstance(cfg, ConfigError):
            return {"ok": False, "message": "config could not be loaded"}
        settings = cfg.settings.google_calendar
        client = GoogleCalendarClient(REPO / settings.credentials_path, REPO / settings.token_path)
        client.authenticate(interactive=False)
        client.ensure_calendar(settings.calendar_name)
        return {"ok": True, "message": "Google Calendar authorized"}
    except Exception as exc:  # report the class and message, never request bodies
        return {"ok": False, "message": f"{type(exc).__name__}: {str(exc)[:200]}"}


def app_signals(start: date, run_date: date) -> dict[str, Any]:
    """Missed / flagged / noted sessions logged in the app from ``start`` to the day before the run.

    Notes go to the coach prompt as they are. Only a session the athlete flagged for the coach
    AND whose note has a health word blocks the run: an unflagged "no pain" must not stop it;
    the coach reads every note and blocks on a real problem (prompt)."""
    end = run_date - timedelta(days=1)
    res = run_cli(["app", "signals", "--start", start.isoformat(), "--end", end.isoformat()])
    if not res["ok"]:
        return {"ok": False, "message": res["message"], "start": start.isoformat(), "end": end.isoformat()}
    data = res["data"] or {}
    for key in ("notes", "flagged", "missed"):
        for sig in data.get(key) or []:
            sig["health_words"] = health_hits(sig.get("notes", ""))
            # Pain reported on the Finish sheet is a health word in its own right (the chips are the athlete saying it).
            if sig.get("pain_areas") is not None:
                sig["health_words"] += ["pain" + (f" ({', '.join(sig['pain_areas'])})" if sig["pain_areas"] else "")]
    return {"ok": True, "message": res["message"], **data}


def apply_app_status(due: list[dict], last_week: dict, app: Optional[dict], run_date: Optional[date] = None) -> None:
    """The app is where the athlete says what happened: a planned session logged done there is
    not missed, one marked missed (or cancelled) there is missed (whatever Strava/Hevy matching
    found). A session moved in the app is due on its new day: it keeps ``moved_from`` and leaves
    the count when its new day is not before ``run_date`` (not due yet)."""
    if not app:
        return
    keys: dict[str, tuple[str, str]] = {}
    for kind, field in (("run", "workouts"), ("lift", "strength_sessions"), ("hyrox", "hyrox_sessions")):
        for s in last_week.get(field) or []:
            if s.get("id"):
                keys[s["id"]] = (kind, str(s["date"]))
    for ids, missed in ((app.get("done_planned_ids") or [], False), (app.get("missed_planned_ids") or [], True)):
        for pid in ids:
            if pid not in keys:
                continue
            kind, day = keys[pid]
            for item in due:
                if item["kind"] == kind and str(item["date"]) == day and item.get("app") is None:
                    item["missed"] = missed
                    item["app"] = "missed" if missed else "done"
                    break
    for m in app.get("moved") or []:
        if m.get("planned_session_id") not in keys:
            continue
        kind, day = keys[m["planned_session_id"]]
        item = next((x for x in due if x["kind"] == kind and str(x["date"]) == day and "moved_from" not in x), None)
        if item is None:
            continue
        item["moved_from"], item["date"] = day, str(m["to_date"])
        if run_date is not None and date.fromisoformat(str(m["to_date"])) >= run_date:
            due.remove(item)


def missed_sessions(last_week: dict, run_date: date, app: Optional[dict] = None) -> dict[str, Any]:
    """Count last week's sessions due before the run date and how many were missed.

    ``app``: the app signals (see :func:`app_signals`); its done / missed marks win."""
    week_no = last_week["week_number"]
    due: list[dict] = []

    runs = run_cli(["plan", "week-execution", "--week", str(week_no)])
    if runs["ok"]:
        for item in (runs["data"] or {}).get("executions", []):
            if date.fromisoformat(str(item["date"])) < run_date:
                missed = item.get("classification") == "MISSED" or not item.get("matched")
                due.append({"kind": "run", "date": item["date"], "type": item.get("workout_type"), "missed": missed})
    elif last_week.get("workouts"):
        return {"ok": False, "message": f"week-execution failed: {runs['message']}"}

    if last_week.get("strength_sessions"):
        lift = run_cli(["lift", "adherence", "--week", str(week_no)])
        if not lift["ok"]:
            return {"ok": False, "message": f"lift adherence failed: {lift['message']}"}
        for item in (lift["data"] or {}).get("sessions", []):
            if date.fromisoformat(str(item["date"])) < run_date:
                due.append({"kind": "lift", "date": item["date"], "type": item.get("title"), "missed": item.get("status") == "missed"})

    if last_week.get("hyrox_sessions"):
        hx = run_cli(["hyrox", "adherence", "--week", str(week_no)])
        if not hx["ok"]:
            return {"ok": False, "message": f"hyrox adherence failed: {hx['message']}"}
        for item in (hx["data"] or {}).get("sessions", []):
            if date.fromisoformat(str(item["date"])) < run_date:
                due.append({"kind": "hyrox", "date": item["date"], "type": item.get("title") or item.get("session_type"), "missed": item.get("status") == "missed"})

    apply_app_status(due, last_week, app, run_date)
    missed = sum(1 for item in due if item["missed"])
    ratio = (missed / len(due)) if due else 0.0
    return {"ok": True, "week_number": week_no, "due": len(due), "missed": missed, "ratio": round(ratio, 2), "sessions": due}


def cmd_precheck(args: argparse.Namespace) -> int:
    run_date = date.fromisoformat(args.run_date)
    mode = args.mode
    run_dir = run_dir_for(run_date, mode)
    run_dir.mkdir(parents=True, exist_ok=True)
    snap = run_dir / "snapshot"
    snap.mkdir(exist_ok=True)

    blockers: list[str] = []
    notes: list[str] = []
    ctx: dict[str, Any] = {
        "run_date": run_date.isoformat(),
        "mode": mode,
        "run_dir": str(run_dir),
        "started_at": datetime.now().astimezone().isoformat(timespec="seconds"),
    }

    # 0. snapshot before anything can write the plan
    if PLAN_PATH.exists():
        shutil.copy2(PLAN_PATH, snap / "current_plan.yaml")
    if APPROVALS_PATH.exists():
        shutil.copy2(APPROVALS_PATH, snap / "approvals.json")
    ctx["snapshot"] = {"plan_sha256": sha256(PLAN_PATH), "approvals_sha256": sha256(APPROVALS_PATH)}

    # 1. syncs and auth
    sync: dict[str, Any] = {}
    strava = run_cli(["sync"], timeout=1800)
    sync["strava"] = {"ok": strava["ok"], "message": strava["message"]}
    if strava["ok"] and isinstance(strava["data"], dict):
        for key in ("activities_imported", "new_activities", "imported", "activities_synced"):
            if key in strava["data"]:
                sync["strava"]["new"] = strava["data"][key]
    if not strava["ok"]:
        blockers.append(f"Strava sync failed: {strava['message']}")
    if not strava["ok"]:
        # Only to explain a failed sync: `auth status` reads the stored access-token
        # expiry, which looks expired between syncs even though sync refreshes it.
        auth = run_cli(["auth", "status"])
        sync["strava_auth"] = {"ok": auth["ok"], "message": auth["message"]}

    # Lifting: HYROX app logs (+ Hevy only when lifting.hevy_enabled is on; lift sync decides).
    lifting = run_cli(["lift", "sync"], timeout=900)
    sync["lifting"] = {"ok": lifting["ok"], "message": lifting["message"]}
    if not lifting["ok"]:
        blockers.append(f"Lifting sync failed: {lifting['message']}")

    # Wellness (Polar + Intervals.icu): notes only; no planning decision reads wellness yet.
    wellness = run_cli(["wellness", "sync"], timeout=600)
    sync["wellness"] = {"ok": wellness["ok"], "message": wellness["message"]}
    if not wellness["ok"]:
        notes.append(f"Wellness sync failed (not a blocker): {wellness['message']}")
    wdata = wellness.get("data") if isinstance(wellness.get("data"), dict) else {}
    if wellness["ok"] and isinstance(wdata.get("sources"), dict):
        for name, source in wdata["sources"].items():
            if isinstance(source, dict) and not source.get("ok"):
                notes.append(f"Wellness source {name} failed (not a blocker): {source.get('message')}")
    if isinstance(wdata.get("warnings"), list):
        for warning in wdata["warnings"]:
            if isinstance(warning, str):
                notes.append(f"Wellness: {warning}")

    # App Profile (age, days, longest session, place, injury) → profile.yaml. A failed pull is a note: the last copy is used.
    pull = run_cli(["app", "profile", "pull"], timeout=300)
    sync["app_profile"] = {"ok": pull["ok"], "message": pull["message"]}
    if not pull["ok"]:
        notes.append(f"App profile pull failed (not a blocker, the last copy is used): {pull['message']}")
    prof = run_cli(["profile", "get"])
    if prof["ok"] and isinstance(prof.get("data"), dict):
        blockers.extend(profile_blockers(prof["data"]))
    else:
        blockers.append(f"Could not read the athlete profile: {prof['message']}")

    if google_enabled():
        google = google_auth_check()
        sync["google_calendar"] = google
        if not google["ok"]:
            blockers.append(f"Google Calendar auth failed: {google['message']}")
    ctx["sync"] = sync

    # 2. macro plan + target week
    approvals = read_json(APPROVALS_PATH) or {}
    macro_ok = bool(approvals.get("macro_approved"))
    plan = load_yaml(PLAN_PATH) if PLAN_PATH.exists() else {}
    monday = target_monday(run_date)
    ctx["target_week_start"] = monday.isoformat()
    ctx["target_week_end"] = (monday + timedelta(days=6)).isoformat()
    target = find_week(plan, monday) if plan else None
    if not plan or not macro_ok:
        blockers.append("No approved macro plan")
    elif target is None:
        plan_end = str(plan.get("end_date"))
        if monday.isoformat() > plan_end:
            blockers.append(f"Next week ({monday}) is beyond the end of the macro plan ({plan_end})")
        else:
            blockers.append(f"The macro plan has no week starting {monday}")
    ctx["macro_approved"] = macro_ok
    if target is not None:
        ctx["target_week"] = {
            "week_number": target.get("week_number"),
            "phase": target.get("phase"),
            "is_recovery_week": target.get("is_recovery_week"),
            "macro_target_volume_km": macro_km(target),
            "macro_target_systemic_load_au": target.get("target_systemic_load_au"),
            "workout_structure_hints": norm(target.get("workout_structure_hints")),
            "already_populated": bool(target.get("workouts") or target.get("strength_sessions") or target.get("hyrox_sessions")),
            "allowed_volume_km": [
                round(macro_km(target) * (1 - VOLUME_TOLERANCE), 1),
                round(macro_km(target) * (1 + VOLUME_TOLERANCE), 1),
            ],
        }
        if ctx["target_week"]["already_populated"]:
            notes.append(f"Week {target.get('week_number')} already has sessions; the run would replace them.")

    # 3. ACWR
    status = run_cli(["status"])
    acwr = None
    if status["ok"]:
        acwr = ((status["data"] or {}).get("acwr") or {}).get("value")
        ctx["metrics_date"] = (status["data"] or {}).get("date")
    ctx["acwr"] = acwr
    if acwr is None:
        notes.append("ACWR unavailable from current metrics.")
    elif acwr > ACWR_LIMIT:
        notes.append(f"Load jump (not a blocker): ACWR {acwr:.2f} is above {ACWR_LIMIT}")

    # 4. what the athlete logged in the app last week: missed / flagged sessions and notes
    app = app_signals(monday - timedelta(days=7), run_date)
    ctx["app"] = app
    if not app.get("ok"):
        blockers.append(f"Could not read the HYROX app logs: {app.get('message')}")
    for sig in app.get("flagged") or []:
        if sig.get("health_words"):
            blockers.append(
                f"Flagged for the coach with a health note (app {sig['date']} {sig['title']}): {', '.join(sig['health_words'])}"
            )

    # 5. last week's adherence
    last = find_week(plan, monday - timedelta(days=7)) if plan else None
    if last is None:
        notes.append("No plan week precedes the target week; adherence not checked.")
    elif not (last.get("workouts") or last.get("strength_sessions") or last.get("hyrox_sessions")):
        notes.append(f"Week {last['week_number']} had no planned sessions; adherence not checked.")
    else:
        adherence = missed_sessions(last, run_date, app if app.get("ok") else None)
        ctx["last_week_adherence"] = adherence
        if not adherence["ok"]:
            blockers.append(f"Could not check last week's sessions: {adherence['message']}")
        elif adherence["due"] and adherence["ratio"] > MISSED_LIMIT:
            blockers.append(
                f"{adherence['missed']} of {adherence['due']} sessions due in week {adherence['week_number']} were missed"
            )

    # 6. injury / illness / pain notes in the last 7 days
    since = run_date - timedelta(days=7)
    flags: list[dict[str, Any]] = []
    memories = run_cli(["memory", "list"])
    if memories["ok"]:
        for mem in (memories["data"] or {}).get("memories", []):
            stamp = str(mem.get("updated_at") or mem.get("created_at") or "")[:10]
            if not stamp or stamp < since.isoformat():
                continue
            hits = health_hits(mem.get("content", ""))
            mtype = str(mem.get("type", "")).lower()
            if mtype in HISTORY_MEMORY_TYPES:
                # Injury history is background, not a report: it never blocks on its own.
                if hits:
                    notes.append(f"Injury history in memory {stamp} (not a blocker): {', '.join(hits)}")
                continue
            if hits:
                flags.append({"source": "memory", "id": mem.get("id"), "date": stamp, "hits": hits, "text": mem.get("content", "")[:200]})
    else:
        blockers.append(f"Could not read memories: {memories['message']}")
    acts = run_cli(["activity", "list", "--since", since.isoformat(), "--has-notes"])
    if acts["ok"]:
        for act in (acts["data"] or {}).get("activities", []):
            text = "\n".join([strip_hevy_log(act.get("description") or ""), act.get("private_note") or ""])
            hits = health_hits(text)
            if hits:
                flags.append({"source": "activity", "id": act.get("id"), "date": act.get("date"), "hits": hits, "text": text.strip()[:200]})
    else:
        blockers.append(f"Could not read activity notes: {acts['message']}")
    ctx["health_flags"] = flags
    for flag in flags:
        blockers.append(f"Health note ({flag['source']} {flag['date']}): {', '.join(flag['hits']) or 'injury memory'}")

    ctx["blockers"] = blockers
    ctx["notes"] = notes
    write_json(run_dir / "context.json", ctx)
    print(json.dumps({"run_dir": str(run_dir), "blockers": blockers, "notes": notes}, ensure_ascii=True))
    return 0


# ---------------------------------------------------------------------------
# check
# ---------------------------------------------------------------------------


def _quality_types(hints: Optional[dict]) -> tuple[Optional[int], Optional[set[str]]]:
    quality = (hints or {}).get("quality") or {}
    max_sessions = quality.get("max_sessions")
    types = quality.get("types")
    allowed = {str(HINT_TYPE_MAP.get(t, t)) for t in types} if types else None
    return max_sessions, allowed


def check_week(file_path: Path, ctx: dict) -> dict[str, Any]:
    violations: list[str] = []
    warnings: list[str] = []
    summary: dict[str, Any] = {"file": str(file_path), "file_sha256": sha256(file_path)}
    target = ctx.get("target_week")
    if not target:
        return {"passed": False, "violations": ["No target week in context"], "warnings": [], "summary": summary}

    snapshot_plan = load_yaml(Path(ctx["run_dir"]) / "snapshot" / "current_plan.yaml")
    macro_week = find_week(snapshot_plan, date.fromisoformat(ctx["target_week_start"])) or {}

    try:
        payload = json.loads(file_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return {"passed": False, "violations": [f"Cannot read week JSON: {exc}"], "warnings": [], "summary": summary}
    weeks = payload.get("weeks") or []
    if len(weeks) != 1:
        violations.append(f"Expected exactly 1 week in the JSON, found {len(weeks)}")
        return {"passed": False, "violations": violations, "warnings": warnings, "summary": summary}
    week = weeks[0]

    for key in FROZEN_WEEK_KEYS:
        if norm(week.get(key)) != norm(macro_week.get(key)):
            violations.append(f"{key} is {week.get(key)!r}, macro says {macro_week.get(key)!r}")
    if macro_week.get("workout_structure_hints") is not None and norm(week.get("workout_structure_hints")) != norm(
        macro_week.get("workout_structure_hints")
    ):
        violations.append("workout_structure_hints differ from the macro week (copy them verbatim)")

    target_km = macro_km(macro_week)
    planned_km = float(week.get("target_volume_km") or 0)
    run_km = round(sum(float(w.get("distance_km") or 0) for w in week.get("workouts") or []), 2)
    summary.update({"macro_target_km": target_km, "planned_target_km": planned_km, "planned_run_km": run_km})
    if target_km > 0:
        delta = (planned_km - target_km) / target_km
        summary["volume_delta_pct"] = round(delta * 100, 1)
        if abs(delta) > VOLUME_TOLERANCE + 1e-9:
            violations.append(f"Volume {planned_km} km is {delta * 100:+.1f}% vs macro {target_km} km (limit +-10%)")
    elif planned_km > 0:
        violations.append(f"Macro target is 0 km but the week plans {planned_km} km")
    if abs(run_km - planned_km) > 0.1:
        violations.append(f"Workouts sum to {run_km} km, target_volume_km is {planned_km}")

    macro_load = float(macro_week.get("target_systemic_load_au") or 0)
    planned_load = float(week.get("target_systemic_load_au") or 0)
    summary.update({"macro_systemic_load_au": macro_load, "planned_systemic_load_au": planned_load})
    if macro_load > 0 and planned_load > macro_load * (1 + SYSTEMIC_TOLERANCE) + 1e-9:
        violations.append(f"Systemic load {planned_load} AU exceeds macro {macro_load} AU by more than 10%")

    max_quality, allowed_types = _quality_types(macro_week.get("workout_structure_hints"))
    quality = [w for w in week.get("workouts") or [] if w.get("workout_type") in QUALITY_TYPES]
    summary["quality_sessions"] = [f"{w.get('date')} {w.get('workout_type')}" for w in quality]
    if max_quality is not None and len(quality) > max_quality:
        violations.append(f"{len(quality)} quality sessions, macro allows {max_quality}")
    if allowed_types is not None:
        extra = sorted({w["workout_type"] for w in quality} - allowed_types)
        if extra:
            violations.append(f"Quality types {extra} not in the macro intent {sorted(allowed_types)}")

    start, end = ctx["target_week_start"], ctx["target_week_end"]
    for group in ("workouts", "strength_sessions", "hyrox_sessions"):
        for item in week.get(group) or []:
            if not (start <= str(item.get("date")) <= end):
                violations.append(f"{group} item dated {item.get('date')} is outside {start}..{end}")

    # loads must equal what the tool computes
    if week.get("strength_sessions"):
        probe = Path(ctx["run_dir"]) / "_loadcheck.json"
        shutil.copy2(file_path, probe)
        res = run_cli(["lift", "suggest-loads", "--file", str(probe), "--overwrite"])
        if not res["ok"]:
            violations.append(f"lift suggest-loads failed: {res['message']}")
        else:
            expected = json.loads(probe.read_text(encoding="utf-8"))["weeks"][0].get("strength_sessions") or []
            for s_idx, session in enumerate(week["strength_sessions"]):
                for e_idx, ex in enumerate(session.get("exercises") or []):
                    try:
                        want = expected[s_idx]["exercises"][e_idx].get("load_kg")
                    except (IndexError, KeyError):
                        want = None
                    if ex.get("load_kg") != want:
                        violations.append(
                            f"Load for {ex.get('title')} ({session.get('date')}) is {ex.get('load_kg')}, tool says {want}"
                        )
        probe.unlink(missing_ok=True)

    validation = run_cli(["plan", "validate-week", "--file", str(file_path)])
    vdata = validation["data"] if isinstance(validation["data"], dict) else {}
    summary["validate_week"] = {"ok": validation["ok"], "message": validation["message"]}
    errors = vdata.get("errors") or []
    if not validation["ok"] or errors:
        violations.append(f"validate-week failed: {validation['message']}")
        for err in errors[:10]:
            violations.append(f"  - {err.get('message', err) if isinstance(err, dict) else err}")
    for item in vdata.get("done_anyway") or []:
        violations.append(f"Accepted in chat only, not possible in this run: {item.get('stop')}")
    for warn in (vdata.get("warnings") or [])[:20]:
        warnings.append(warn.get("message", str(warn)) if isinstance(warn, dict) else str(warn))

    return {"passed": not violations, "violations": violations, "warnings": warnings, "summary": summary}


def cmd_check(args: argparse.Namespace) -> int:
    ctx = read_json(Path(args.run_dir) / "context.json")
    if ctx is None:
        print(json.dumps({"passed": False, "violations": ["context.json missing - run precheck first"]}))
        return 1
    result = check_week(Path(args.file), ctx)
    write_json(Path(args.run_dir) / "check.json", result)
    print(json.dumps(result, indent=2, ensure_ascii=True, default=str))
    return 0 if result["passed"] else 1


# ---------------------------------------------------------------------------
# approve
# ---------------------------------------------------------------------------


def cmd_approve(args: argparse.Namespace) -> int:
    run_dir = Path(args.run_dir)
    ctx = read_json(run_dir / "context.json")
    if ctx is None:
        print(json.dumps({"approved": False, "reason": "context.json missing"}))
        return 1
    if ctx.get("mode") != "live":
        print(json.dumps({"approved": False, "reason": "dry run: approval is never recorded"}))
        return 1
    if ctx.get("blockers"):
        print(json.dumps({"approved": False, "reason": "stop conditions present", "blockers": ctx["blockers"]}, ensure_ascii=True))
        return 1
    file_path = Path(args.file)
    result = check_week(file_path, ctx)
    write_json(run_dir / "check.json", result)
    if not result["passed"]:
        print(json.dumps({"approved": False, "reason": "check failed", "violations": result["violations"]}, ensure_ascii=True))
        return 1
    week_no = ctx["target_week"]["week_number"]
    res = run_cli(["approvals", "approve-week", "--week", str(week_no), "--file", str(file_path), "--note", STANDING_NOTE])
    if not res["ok"]:
        print(json.dumps({"approved": False, "reason": f"approve-week failed: {res['message']}"}, ensure_ascii=True))
        return 1
    record = {"week_number": week_no, "file": str(file_path.resolve()), "file_sha256": sha256(file_path), "note": STANDING_NOTE}
    write_json(run_dir / "approval.json", record)
    print(json.dumps({"approved": True, **record}, ensure_ascii=True))
    return 0


# ---------------------------------------------------------------------------
# finalize
# ---------------------------------------------------------------------------


def audit(ctx: dict, run_dir: Path) -> dict[str, Any]:
    """Compare the live plan with the snapshot. Returns {ok, changed, problems}."""
    snap_plan_path = run_dir / "snapshot" / "current_plan.yaml"
    problems: list[str] = []
    plan_changed = sha256(PLAN_PATH) != ctx["snapshot"]["plan_sha256"]
    approvals_changed = sha256(APPROVALS_PATH) != ctx["snapshot"]["approvals_sha256"]

    if ctx["mode"] == "dry":
        if plan_changed:
            problems.append("Dry run changed the plan file")
        if approvals_changed:
            problems.append("Dry run changed the approvals state")
        return {"ok": not problems, "changed": plan_changed, "problems": problems}

    if not plan_changed:
        return {"ok": True, "changed": False, "problems": problems}

    before = load_yaml(snap_plan_path)
    after = load_yaml(PLAN_PATH)
    for key in MACRO_PLAN_KEYS:
        if norm(before.get(key)) != norm(after.get(key)):
            problems.append(f"Macro field '{key}' changed")
    target_no = (ctx.get("target_week") or {}).get("week_number")
    weeks_before = {w["week_number"]: w for w in before.get("weeks") or []}
    weeks_after = {w["week_number"]: w for w in after.get("weeks") or []}
    if set(weeks_before) != set(weeks_after):
        problems.append("The set of plan weeks changed")
    for number, week in weeks_before.items():
        if number != target_no and norm(week) != norm(weeks_after.get(number)):
            problems.append(f"Week {number} changed but only week {target_no} may change")

    approval = read_json(run_dir / "approval.json")
    state = read_json(APPROVALS_PATH) or {}
    weekly = state.get("weekly_approval") or {}
    if approval is None:
        problems.append("Plan changed without a gate approval")
    else:
        if weekly.get("week_number") != target_no or weekly.get("note") != STANDING_NOTE:
            problems.append("Approval state does not match the standing approval")
        if sha256(Path(approval["file"])) != approval["file_sha256"]:
            problems.append("Week JSON was modified after approval")
        else:
            approved = json.loads(Path(approval["file"]).read_text(encoding="utf-8"))["weeks"][0]
            applied = weeks_after.get(target_no) or {}
            from resilio.core.week_checks import same_sessions

            if not applied.get("workouts") and approved.get("workouts"):
                problems.append(f"Week {target_no} has no workouts after apply")
            else:
                problems.extend(f"Applied week {target_no} differs from the approved JSON: {p}"
                                for p in same_sessions(approved, applied))
            for key in FROZEN_WEEK_KEYS:
                if norm(applied.get(key)) != norm(weeks_before.get(target_no, {}).get(key)):
                    problems.append(f"Week {target_no} {key} changed")
    if approvals_changed and approval is None:
        problems.append("Approvals state changed without a gate approval")
    return {"ok": not problems, "changed": True, "problems": problems}


def restore_snapshot(run_dir: Path) -> None:
    snap = run_dir / "snapshot"
    if (snap / "current_plan.yaml").exists():
        shutil.copy2(snap / "current_plan.yaml", PLAN_PATH)
    if (snap / "approvals.json").exists():
        shutil.copy2(snap / "approvals.json", APPROVALS_PATH)


def alert_slot(run_date: date) -> tuple[str, str]:
    """Sunday 18:00 on the run date, or 15 minutes from now if that has passed."""
    now = datetime.now()
    slot = datetime(run_date.year, run_date.month, run_date.day, 18, 0)
    if slot <= now:
        slot = (now + timedelta(minutes=15)).replace(second=0, microsecond=0)
    return slot.date().isoformat(), slot.strftime("%H:%M")


def app_report_lines(app: Optional[dict]) -> list[str]:
    if not app:
        return []
    if not app.get("ok"):
        return [f"- HYROX app logs: FAILED - {app.get('message')}"]
    out = [f"- HYROX app ({app.get('start')} to {app.get('end')}): {len(app.get('missed') or [])} missed, "
           f"{len(app.get('flagged') or [])} flagged, {len(app.get('notes') or [])} with notes, "
           f"{len(app.get('moved') or [])} moved"]
    for m in app.get("moved") or []:
        out.append(f"  - moved {m['title']} {m['from_date']} -> {m['to_date']}" + (f": {m['note']}" if m.get("note") else ""))
    for sig in app.get("missed") or []:
        out.append(f"  - missed {sig['date']} {sig['title']}" + (f": {sig['notes']}" if sig.get("notes") else ""))
    for sig in app.get("flagged") or []:
        felt = f" [felt {sig['feel']}]" if sig.get("feel") else ""
        out.append(f"  - flagged {sig['date']} {sig['title']}{felt}: {sig.get('notes') or '(no note)'}")
    for sig in app.get("notes") or []:
        if sig.get("status") != "missed" and not sig.get("flag_for_coach"):
            words = f" [health words: {', '.join(sig['health_words'])}]" if sig.get("health_words") else ""
            out.append(f"  - note {sig['date']} {sig['title']}{words}: {sig['notes'][:300]}")
    return out


def _bullets(items: list[str], empty: str = "none") -> str:
    return "\n".join(f"- {item}" for item in items) if items else f"- {empty}"


def push_week_to_app(
    mode: str, status: str, week_no: Optional[int], rolled_back: bool, run_dir: Path, decision: dict
) -> Optional[dict]:
    """Week N to the HYROX app.

    live: after an apply (or a roll back, so the app matches the restored plan).
    dry: the generated week is not in the plan, so it is pushed from its JSON: as a preview
    (no writes), or for real to a staging login when RESILIO_APP_STAGING_EMAIL is set."""
    if not week_no:
        return None
    if mode == "live":
        if status != "applied" and not rolled_back:
            return None
        res = run_cli(["app", "push", "--week", str(week_no)])
        return {"ok": res["ok"], "message": res["message"], "target": "athlete"}
    weekly = Path(str(decision.get("file") or run_dir / f"weekly_plan_w{week_no}.json"))
    if not weekly.is_absolute():
        weekly = REPO / weekly
    if not weekly.exists():
        return None
    staging = os.environ.get("RESILIO_APP_STAGING_EMAIL")
    args = ["app", "push", "--from-json", str(weekly)]
    if staging:
        res = run_cli(args, env={"HYROX_ATHLETE_EMAIL": staging})
        return {"ok": res["ok"], "message": res["message"], "target": "staging"}
    res = run_cli(args + ["--dry-run"])
    return {"ok": res["ok"], "message": res["message"], "target": "preview"}


def send_fitness(mode: str, app_push: Optional[dict]) -> Optional[dict]:
    """The app's Fitness inputs (``resilio app fitness``) after a live run. A real push to the athlete already
    sent them; a dry run writes nothing. A failure is a report line, never a stop."""
    if mode != "live" or (app_push and app_push.get("target") == "athlete"):
        return None
    res = run_cli(["app", "fitness"])
    return {"ok": res["ok"], "message": res["message"]}


def fitness_line(fitness: dict) -> str:
    return f"- Fitness to the app: {'ok' if fitness['ok'] else 'not updated'} - {fitness['message']}"


def cmd_finalize(args: argparse.Namespace) -> int:
    from resilio.cli.commands.calendar import create_alert_event, sync_current_plan

    run_date = date.fromisoformat(args.run_date)
    mode = args.mode
    run_dir = run_dir_for(run_date, mode)
    ctx = read_json(run_dir / "context.json") or {
        "run_date": run_date.isoformat(),
        "mode": mode,
        "run_dir": str(run_dir),
        "blockers": ["Precheck did not complete"],
        "notes": [],
        "snapshot": {"plan_sha256": sha256(PLAN_PATH), "approvals_sha256": sha256(APPROVALS_PATH)},
    }
    decision = read_json(run_dir / "decision.json") or {}
    check = read_json(run_dir / "check.json")
    approval = read_json(run_dir / "approval.json")
    target = ctx.get("target_week") or {}
    week_no = target.get("week_number")

    reasons = list(ctx.get("blockers") or [])
    if args.coach_exit is not None and args.coach_exit != 0 and not args.coach_skipped:
        reasons.append(f"Coach run exited with code {args.coach_exit}")
    if not args.coach_skipped and not decision:
        reasons.append("Coach run did not record a decision")
    if decision.get("status") == "blocked":
        reasons.extend(decision.get("reasons") or ["Coach blocked the week"])
    if check is not None and not check.get("passed"):
        reasons.extend(f"Limit check: {v}" for v in check.get("violations", []) if not v.startswith("  -"))
    if not args.coach_skipped and check is None and not ctx.get("blockers"):
        reasons.append("No limit check was run on a generated week")

    reasons = list(dict.fromkeys(r.removeprefix("Precheck blocker: ").strip() for r in reasons))
    result = audit(ctx, run_dir)
    rolled_back = False
    calendar: Optional[dict] = None
    if not result["ok"]:
        reasons.extend(f"Audit: {p}" for p in result["problems"])
        if mode == "live" and result["changed"]:
            restore_snapshot(run_dir)
            rolled_back = True

    if mode == "dry":
        status = "would_block" if reasons else "would_apply"
    elif result["changed"] and result["ok"] and approval and not reasons:
        status = "applied"
    else:
        status = "blocked"
        if not reasons:
            reasons.append("Week was not applied")
        if result["changed"] and not rolled_back:
            restore_snapshot(run_dir)
            rolled_back = True

    use_calendar = google_enabled()
    if use_calendar and mode == "live" and week_no and (status == "applied" or rolled_back):
        env = sync_current_plan(REPO, week_numbers=[week_no], interactive_auth=False)
        calendar = {"ok": env.ok, "message": env.message}
        if status == "applied" and not env.ok:
            reasons.append(f"Calendar sync failed after apply: {env.message}")

    app_push = push_week_to_app(mode, status, week_no, rolled_back, run_dir, decision)
    if status == "applied" and app_push and not app_push["ok"]:
        reasons.append(f"App push failed after apply: {app_push['message']}")
    fitness = send_fitness(mode, app_push)

    alert: Optional[dict] = None
    if use_calendar and status in ("blocked", "would_block"):
        title = f"Resilio: review week {week_no if week_no else '?'}"
        description = "Automated weekly run did not apply next week.\n\n" + "\n".join(f"- {r}" for r in reasons)
        description += f"\n\nReport: {report_path_for(run_date, mode).relative_to(REPO)}"
        on_date, at_time = alert_slot(run_date)
        env = create_alert_event(
            REPO,
            on_date=on_date,
            at_time=at_time,
            title=title,
            description=description,
            dry_run=(mode == "dry"),
            interactive_auth=False,
        )
        alert = {"ok": env.ok, "message": env.message, "date": on_date, "time": at_time, "title": title}

    summary_md = (run_dir / "summary.md").read_text(encoding="utf-8") if (run_dir / "summary.md").exists() else ""
    lines: list[str] = []
    label = {"applied": "APPLIED", "blocked": "BLOCKED", "would_apply": "DRY RUN - would apply", "would_block": "DRY RUN - would block"}[status]
    lines.append(f"# Weekly automation - {run_date.isoformat()} - {label}")
    lines.append("")
    lines.append(f"- Mode: {mode}")
    if week_no:
        lines.append(
            f"- Target: week {week_no} ({ctx.get('target_week_start')} to {ctx.get('target_week_end')}), "
            f"phase {target.get('phase')}, recovery week: {target.get('is_recovery_week')}"
        )
        lines.append(
            f"- Macro target: {target.get('macro_target_volume_km')} km (allowed {target.get('allowed_volume_km', ['?', '?'])[0]}"
            f"-{target.get('allowed_volume_km', ['?', '?'])[1]} km), systemic load {target.get('macro_target_systemic_load_au')} AU"
        )
    else:
        lines.append(f"- Target: week starting {ctx.get('target_week_start', '?')} (not in macro plan)")
    lines.append("")
    if status in ("blocked", "would_block"):
        lines.append("## Why it was blocked")
        lines.append(_bullets(reasons))
        lines.append("")
    lines.append("## Sync")
    for name, item in (ctx.get("sync") or {}).items():
        extra = f" ({item['new']} new)" if item.get("new") is not None else ""
        lines.append(f"- {name}: {'ok' if item.get('ok') else 'FAILED'}{extra} - {item.get('message', '')}")
    lines.append("")
    lines.append("## Stop conditions")
    acwr = ctx.get("acwr")
    lines.append(f"- ACWR: {acwr if acwr is not None else 'n/a'} (limit {ACWR_LIMIT}; metrics as of {ctx.get('metrics_date', '?')})")
    adherence = ctx.get("last_week_adherence")
    if adherence and adherence.get("ok"):
        lines.append(
            f"- Last week (week {adherence['week_number']}): {adherence['missed']} of {adherence['due']} sessions due were missed (limit 50%)"
        )
    flags = ctx.get("health_flags") or []
    lines.append(f"- Injury/illness/pain notes in last 7 days: {len(flags)}")
    for flag in flags:
        lines.append(f"  - {flag['source']} {flag['date']}: {flag['text']}")
    lines.append(f"- Macro plan approved: {ctx.get('macro_approved')}")
    lines.extend(app_report_lines(ctx.get("app")))
    for note in ctx.get("notes") or []:
        lines.append(f"- Note: {note}")
    lines.append("")
    if summary_md.strip():
        lines.append("## Coach summary (what changed vs the macro and why)")
        lines.append(summary_md.strip())
        lines.append("")
    elif args.coach_skipped:
        lines.append("## Coach summary")
        lines.append("- Not run: a stop condition was hit before planning.")
        lines.append("")
    lines.append("## Validation")
    if check is None:
        lines.append("- No generated week was checked.")
    else:
        s = check.get("summary", {})
        lines.append(f"- Limit check: {'PASSED' if check.get('passed') else 'FAILED'}")
        if "volume_delta_pct" in s:
            lines.append(f"- Volume: {s.get('planned_target_km')} km vs macro {s.get('macro_target_km')} km ({s['volume_delta_pct']:+.1f}%)")
        lines.append(f"- Systemic load: {s.get('planned_systemic_load_au')} AU vs macro {s.get('macro_systemic_load_au')} AU")
        lines.append(f"- Quality sessions: {', '.join(s.get('quality_sessions') or []) or 'none'}")
        vw = s.get("validate_week") or {}
        lines.append(f"- validate-week: {'ok' if vw.get('ok') else 'FAILED'} - {vw.get('message', '')}")
        for v in check.get("violations", []):
            lines.append(f"  - violation: {v.strip()}")
        for w in check.get("warnings", []):
            lines.append(f"  - warning: {w}")
    lines.append("")
    lines.append("## Outcome")
    if mode == "dry":
        lines.append("- Dry run: no approval recorded, nothing applied, no Hevy push, no app write for the athlete.")
    elif status == "applied":
        lines.append(f"- Approved ({STANDING_NOTE}) and applied week {week_no}. Hevy program unchanged (no push).")
    else:
        lines.append("- Nothing applied; the current plan is kept.")
    lines.append(f"- Plan audit vs snapshot: {'ok' if result['ok'] else 'FAILED'}" + (" - rolled back to snapshot" if rolled_back else ""))
    if calendar:
        lines.append(f"- Calendar sync (week {week_no}): {'ok' if calendar['ok'] else 'FAILED'} - {calendar['message']}")
    if app_push:
        where = {"athlete": "", "staging": " to the STAGING login", "preview": " (preview, nothing written)"}[app_push["target"]]
        lines.append(f"- App push (week {week_no}){where}: {'ok' if app_push['ok'] else 'FAILED'} - {app_push['message']}")
    if fitness:
        lines.append(fitness_line(fitness))
    if status in ("blocked", "would_block"):
        lines.append(
            "- The sessions already planned for that week stay."
            if target.get("already_populated")
            else "- The week stays empty: BASE shows \"Next week isn't planned yet\" on Today from Sunday noon."
        )
    if alert:
        verb = "would create" if mode == "dry" else ("created" if alert["ok"] else "FAILED to create")
        lines.append(f"- Calendar alert: {verb} \"{alert['title']}\" on {alert['date']} {alert['time']} - {alert['message']}")
    lines.append("")
    report = report_path_for(run_date, mode)
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text("\n".join(lines), encoding="utf-8")

    final = {"status": status, "report": str(report), "reasons": reasons, "rolled_back": rolled_back}
    write_json(run_dir / "final.json", final)
    print(json.dumps(final, ensure_ascii=True))
    return 0 if status in ("applied", "would_apply", "would_block") else 2


# ---------------------------------------------------------------------------


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("precheck")
    p.add_argument("--run-date", required=True)
    p.add_argument("--mode", choices=["live", "dry"], required=True)
    p.set_defaults(func=cmd_precheck)

    p = sub.add_parser("check")
    p.add_argument("--run-dir", required=True)
    p.add_argument("--file", required=True)
    p.set_defaults(func=cmd_check)

    p = sub.add_parser("approve")
    p.add_argument("--run-dir", required=True)
    p.add_argument("--file", required=True)
    p.set_defaults(func=cmd_approve)

    p = sub.add_parser("finalize")
    p.add_argument("--run-date", required=True)
    p.add_argument("--mode", choices=["live", "dry"], required=True)
    p.add_argument("--coach-exit", type=int, default=None)
    p.add_argument("--coach-skipped", action="store_true")
    p.set_defaults(func=cmd_finalize)

    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    sys.exit(main())
