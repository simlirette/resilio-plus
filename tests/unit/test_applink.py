"""Coach <-> HYROX app link (spec V2): plan push rows, Supabase REST client, app logs -> lifting."""

from __future__ import annotations

import json
from datetime import date, datetime, timezone

import httpx
import pytest

from resilio.core.applink import client as client_mod
from resilio.core.applink.client import AppLinkError, SupabaseRest, load_app_config
from resilio.core.applink.logs import fetch_moves, log_to_workout, moved_sessions, sync_app_logs, week_signals
from resilio.core.applink.push import plan_rows, push_plan, run_title
from resilio.core.lifting.prescription import adherence
from resilio.core.lifting.store import LiftingStore, is_app_workout_id
from resilio.core.lifting.sync import sync_workouts
from resilio.schemas.lifting import HevyExercise, HevySet, HevyWorkout

AID = "11111111-1111-1111-1111-111111111111"


def _plan() -> dict:
    return {
        "id": "plan_x",
        "goal": {"type": "hyrox", "target_date": "2027-04-17", "target_time": "1:00:00"},
        "phases": [{"phase": "base", "start_date": "2026-11-30", "end_date": "2027-01-03", "weeks": 5}],
        "weeks": [
            {
                "week_number": 1, "phase": "base", "start_date": "2026-11-30", "end_date": "2026-12-06",
                "target_volume_km": 14.0, "is_recovery_week": False, "notes": "w1",
                "workouts": [{"id": "w_1", "date": "2026-12-01", "workout_type": "long_run", "distance_km": 3.5}],
                "strength_sessions": [{"id": "s_1", "date": "2026-11-30", "title": "Legs + abs", "time_of_day": "17:00",
                                       "session_type": "legs", "exercises": []}],
                "hyrox_sessions": [{"id": "h_1", "date": "2026-12-02", "title": "HYROX technique", "time_of_day": None,
                                    "segments": []}],
            },
            {
                "week_number": 2, "phase": "base", "start_date": "2026-12-07", "end_date": "2026-12-13",
                "target_volume_km": 16.0, "is_recovery_week": False, "notes": None,
                "workouts": [{"id": "w_2", "date": "2026-12-08", "workout_type": "easy", "distance_km": 4}],
                "strength_sessions": [], "hyrox_sessions": [],
            },
        ],
    }


# ------------------------------------------------------------------ plan rows


def test_run_title_matches_the_app():
    assert run_title({"workout_type": "easy", "distance_km": 3.5}) == "Easy run · 3.5 km"
    assert run_title({"workout_type": "long_run", "distance_km": 12.0}) == "Long run · 12 km"


def test_plan_rows_shape_and_week_filter():
    rows = plan_rows(_plan(), AID, "2026-12-01T00:00:00Z", weeks={2}, race_run_pace="3:52")
    assert rows["meta"] == {
        "athlete_id": AID, "plan_id": "plan_x",
        "goal": {"type": "hyrox", "target_date": "2027-04-17", "target_time": "1:00:00", "race_run_pace": "3:52"},
        "phases": _plan()["phases"], "updated_at": "2026-12-01T00:00:00Z",
    }
    assert [w["week_number"] for w in rows["weeks"]] == [1, 2]  # every week row, always
    assert [s["id"] for s in rows["sessions"]] == ["w_2"]  # only the pushed week's sessions


def test_plan_rows_kinds_titles_times_and_payload_as_is():
    rows = plan_rows(_plan(), AID, "t")
    by_id = {s["id"]: s for s in rows["sessions"]}
    assert by_id["w_1"]["kind"] == "run" and by_id["w_1"]["title"] == "Long run · 3.5 km"
    assert by_id["w_1"]["time_of_day"] is None  # runs: no made-up time of day
    assert by_id["s_1"]["kind"] == "strength" and by_id["s_1"]["time_of_day"] == "17:00"
    assert by_id["h_1"]["kind"] == "hyrox" and by_id["h_1"]["title"] == "HYROX technique"
    assert by_id["s_1"]["payload"] == _plan()["weeks"][0]["strength_sessions"][0]  # coach object as-is


class FakeDb:
    def __init__(self):
        self.calls: list[tuple] = []

    def upsert(self, table, rows, on_conflict):
        self.calls.append(("upsert", table, len(rows), on_conflict))
        return len(rows)

    def delete(self, table, params):
        self.calls.append(("delete", table, dict(params)))
        return 1 if "week_number" in params else 0


def test_push_plan_upserts_and_removes_sessions_no_longer_planned():
    db = FakeDb()
    rep = push_plan(db, _plan(), AID, weeks={1}, now="t")
    assert ("upsert", "plan_meta", 1, "athlete_id") in db.calls
    assert ("upsert", "plan_weeks", 2, "athlete_id,plan_id,week_number") in db.calls
    assert ("upsert", "plan_sessions", 3, "athlete_id,id") in db.calls
    week_delete = next(c for c in db.calls if c[0] == "delete" and "week_number" in c[2])
    assert week_delete[2]["week_number"] == "eq.1" and week_delete[2]["plan_id"] == "eq.plan_x"
    assert week_delete[2]["id"] == 'not.in.("w_1","s_1","h_1")'
    stale = [c for c in db.calls if c[0] == "delete" and c[2].get("plan_id") == "neq.plan_x"]
    assert {c[1] for c in stale} == {"plan_weeks", "plan_sessions"}
    assert rep.sessions_upserted == 3 and rep.sessions_removed == 1
    assert rep.by_week == {1: {"run": 1, "strength": 1, "hyrox": 1}}
    assert not any(c[1] == "session_logs" for c in db.calls)  # logs are never touched


def test_push_plan_empty_week_clears_its_sessions():
    db = FakeDb()
    plan = _plan()
    plan["weeks"][1]["workouts"] = []
    push_plan(db, plan, AID, weeks={2}, now="t")
    week_delete = next(c for c in db.calls if c[0] == "delete" and "week_number" in c[2])
    assert "id" not in week_delete[2]  # nothing to keep: every session of week 2 goes


def test_push_plan_dry_run_writes_nothing():
    db = FakeDb()
    rep = push_plan(db, _plan(), AID, weeks=None, dry_run=True, now="t")
    assert db.calls == [] and rep.dry_run and rep.weeks == [1, 2] and rep.sessions_upserted == 4


# ------------------------------------------------------------------ REST client


def _transport(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_select_pages_until_a_short_page(monkeypatch):
    monkeypatch.setattr(client_mod, "PAGE", 2)
    seen = []

    def handler(req: httpx.Request):
        seen.append(dict(req.url.params))
        off = int(req.url.params["offset"])
        return httpx.Response(200, json=[{"i": off}, {"i": off + 1}] if off < 4 else [{"i": off}])

    db = SupabaseRest("https://x.supabase.co", "secret-key", http=_transport(handler))
    rows = db.select("session_logs", {"select": "*"})
    assert [r["i"] for r in rows] == [0, 1, 2, 3, 4]
    assert [p["offset"] for p in seen] == ["0", "2", "4"]


def test_upsert_sends_merge_duplicates_and_service_key():
    got = {}

    def handler(req: httpx.Request):
        got.update(path=req.url.path, params=dict(req.url.params), prefer=req.headers["Prefer"],
                   auth=req.headers["Authorization"], apikey=req.headers["apikey"], body=json.loads(req.content))
        return httpx.Response(201)

    db = SupabaseRest("https://x.supabase.co/", "secret-key", http=_transport(handler))
    assert db.upsert("plan_sessions", [{"id": "a"}], "athlete_id,id") == 1
    assert got["path"] == "/rest/v1/plan_sessions" and got["params"] == {"on_conflict": "athlete_id,id"}
    assert "resolution=merge-duplicates" in got["prefer"]
    assert got["auth"] == "Bearer secret-key" and got["apikey"] == "secret-key"
    assert got["body"] == [{"id": "a"}]


def test_auth_error_never_echoes_the_key():
    db = SupabaseRest("https://x.supabase.co", "secret-key", http=_transport(lambda r: httpx.Response(401, text="secret-key")))
    with pytest.raises(AppLinkError) as exc:
        db.select("athletes", {})
    assert exc.value.kind == "auth" and "secret-key" not in exc.value.message


def test_network_error_retries_once_then_fails():
    calls = []

    def handler(req):
        calls.append(1)
        raise httpx.ConnectError("down", request=req)

    db = SupabaseRest("https://x.supabase.co", "k", http=_transport(handler))
    with pytest.raises(AppLinkError) as exc:
        db.delete("plan_sessions", {"id": "eq.a"})
    assert exc.value.kind == "network" and len(calls) == 2


def test_athlete_id_from_login_email():
    def handler(req: httpx.Request):
        if req.url.path == "/auth/v1/admin/users":
            return httpx.Response(200, json={"users": [{"id": "u1", "email": "Athlete@Example.com"}]})
        assert req.url.params["auth_user_id"] == "eq.u1"
        return httpx.Response(200, json=[{"id": AID}])

    db = SupabaseRest("https://x.supabase.co", "k", http=_transport(handler))
    assert db.athlete_id("athlete@example.com") == AID


def test_athlete_id_unknown_email_is_not_found():
    db = SupabaseRest("https://x.supabase.co", "k", http=_transport(lambda r: httpx.Response(200, json={"users": []})))
    with pytest.raises(AppLinkError) as exc:
        db.athlete_id("nobody@example.com")
    assert exc.value.kind == "not_found"


def test_config_from_secrets_with_env_override(tmp_path, monkeypatch):
    (tmp_path / "config").mkdir()
    (tmp_path / "config" / "secrets.local.yaml").write_text(
        "hyrox_app:\n  supabase_url: https://a.supabase.co/\n  service_role_key: k1\n  athlete_email: a@x.io\n",
        encoding="utf-8")
    for var in ("HYROX_SUPABASE_URL", "HYROX_SERVICE_ROLE_KEY", "HYROX_ATHLETE_EMAIL"):
        monkeypatch.delenv(var, raising=False)
    cfg = load_app_config(tmp_path)
    assert cfg.url == "https://a.supabase.co" and cfg.service_key == "k1" and cfg.athlete_email == "a@x.io"
    monkeypatch.setenv("HYROX_ATHLETE_EMAIL", "staging@x.io")
    assert load_app_config(tmp_path).athlete_email == "staging@x.io"


def test_config_missing_keys_is_a_config_error(tmp_path, monkeypatch):
    for var in ("HYROX_SUPABASE_URL", "HYROX_SERVICE_ROLE_KEY", "HYROX_ATHLETE_EMAIL"):
        monkeypatch.delenv(var, raising=False)
    with pytest.raises(AppLinkError) as exc:
        load_app_config(tmp_path)
    assert exc.value.kind == "config" and "service_role_key" in exc.value.message


# ------------------------------------------------------------------ app logs -> lifting


def _set(kg, reps, done=True, type_="normal", dur=None):
    return {"type": type_, "weight_kg": kg, "reps": reps, "duration_seconds": dur, "distance_meters": None,
            "done": done, "ph": {"weight_kg": kg, "reps": reps, "duration_seconds": None}}


def _log(**kw) -> dict:
    base = {
        "id": "log_s_1", "planned_session_id": "s_1", "date": "2026-11-30", "kind": "strength", "title": "Legs + abs",
        "status": "done", "started_at": "2026-11-30T16:02:00+00:00", "ended_at": "2026-11-30T17:05:00+00:00",
        "rpe": 7, "notes": "No pain.", "flag_for_coach": False, "source": "app", "deleted": False,
        "updated_at": "2026-11-30T17:05:00+00:00", "created_at": "2026-11-30T16:02:00+00:00",
        "payload": {"duration_seconds": 3780.4, "exercises": [
            {"template_id": "43573BB8", "title": "Air Bike", "section": "warmup", "sets": [_set(None, None, dur=240)]},
            {"template_id": "3D0C7C75", "title": "Goblet Squat", "section": "main",
             "sets": [_set(24, 8, type_="warmup"), _set(32, 8), _set(32, 7), _set(None, None, done=False)]},
            {"template_id": "AAAA0000", "title": "Skipped", "section": "main", "sets": [_set(10, 10, done=False)]},
            {"template_id": None, "title": "Hip stretch", "section": "cooldown", "added": True,
             "sets": [_set(None, None, dur=120)]},
        ]},
    }
    base.update(kw)
    return base


def test_log_to_workout_keeps_done_sets_section_and_duration():
    w = log_to_workout(_log())
    assert w is not None and w.id == "log_s_1" and w.source == "app" and w.planned_session_id == "s_1"
    assert w.duration_seconds == 3780 and w.rpe == 7 and w.description == "No pain."
    assert w.start_time == datetime(2026, 11, 30, 16, 2, tzinfo=timezone.utc)
    titles = [e.title for e in w.exercises]
    assert titles == ["Air Bike", "Goblet Squat", "Hip stretch"]  # exercise with no done set dropped
    squat = w.exercises[1]
    assert squat.section == "main" and [s.weight_kg for s in squat.sets] == [24, 32, 32]
    assert [s.type for s in squat.sets] == ["warmup", "normal", "normal"] and [s.index for s in squat.sets] == [0, 1, 2]
    assert w.exercises[0].sets[0].duration_seconds == 240 and w.exercises[0].sets[0].weight_kg is None
    assert w.exercises[2].exercise_template_id == "" and w.exercises[2].section == "cooldown"


@pytest.mark.parametrize("change", [{"status": "in_progress"}, {"status": "missed"}, {"deleted": True}, {"kind": "hyrox"}])
def test_log_to_workout_only_done_strength(change):
    assert log_to_workout(_log(**change)) is None


def test_log_without_start_time_uses_its_date():
    w = log_to_workout(_log(started_at=None))
    assert w is not None and w.local_date == date(2026, 11, 30)


def _hevy_workout(wid="0b1e7c2a-1111-4c3a-9f00-000000000001") -> HevyWorkout:
    return HevyWorkout(id=wid, title="Push", start_time=datetime(2026, 11, 28, 12, tzinfo=timezone.utc),
                       exercises=[HevyExercise(title="Dip", exercise_template_id="6FCD7755",
                                               sets=[HevySet(reps=12)])])


def test_sync_app_logs_add_unchanged_update_remove(tmp_path):
    store = LiftingStore(tmp_path)
    store.save_workout(_hevy_workout())
    first = sync_app_logs([_log(), _log(id="log_s_2", planned_session_id="s_2", status="in_progress")], store)
    assert (first.added, first.skipped_not_done, first.total_app_workouts) == (1, 1, 1)
    path = tmp_path / "workouts" / "2026-11" / "log_s_1.yaml"
    text = path.read_text(encoding="utf-8")
    assert "source: app" in text and "section: main" in text and "duration_seconds: 3780" in text

    again = sync_app_logs([_log()], store)
    assert (again.added, again.updated, again.unchanged) == (0, 0, 1)

    edited = _log(updated_at="2026-11-30T18:00:00+00:00", rpe=8)
    assert sync_app_logs([edited], store).updated == 1

    gone = sync_app_logs([_log(deleted=True)], store)
    assert gone.removed == 1 and not path.exists()
    assert store.has_workout(_hevy_workout().id)  # Hevy files are never touched


def test_hevy_files_keep_their_shape(tmp_path):
    store = LiftingStore(tmp_path)
    p = store.save_workout(_hevy_workout())
    text = p.read_text(encoding="utf-8")
    for key in ("source:", "planned_session_id:", "flag_for_coach:", "section:"):
        assert key not in text


def test_hevy_full_sync_never_deletes_app_workouts(tmp_path):
    store = LiftingStore(tmp_path)
    sync_app_logs([_log()], store)
    stale_hevy = _hevy_workout("0b1e7c2a-1111-4c3a-9f00-00000000dead")
    store.save_workout(stale_hevy)

    class Hevy:
        def iter_workouts(self):
            return iter([_hevy_workout().model_dump(mode="json")])

    summary = sync_workouts(Hevy(), store, full=True)
    assert summary.deleted == 1 and not store.has_workout(stale_hevy.id)
    assert store.has_workout("log_s_1")


def test_app_ids():
    assert is_app_workout_id("log_s_1") and is_app_workout_id("x_3f2a") and not is_app_workout_id("0b1e7c2a-1111")


def test_adherence_counts_an_app_session(tmp_path):
    from types import SimpleNamespace

    store = LiftingStore(tmp_path)
    sync_app_logs([_log()], store)
    planned = [SimpleNamespace(date=date(2026, 11, 30), title="Legs + abs", exercises=[
        SimpleNamespace(exercise_template_id="3D0C7C75", title="Goblet Squat", sets=2, rep_range=[6, 8], load_kg=32.0)])]
    rep = adherence(planned, store.load_workouts(), week_number=1)
    assert rep.sessions[0].status == "completed" and rep.sessions[0].workout_id == "log_s_1"
    assert rep.sessions[0].exercises[0].sets_done == 2  # the warm-up set is not a working set


# ------------------------------------------------------------------ HYROX app logs → lifting volume


def _it(label, kind="exercise", rnd=1, done=True, ex_id=None, st=1, tid=None, reps=None, kg=None, dur=None, dist=None,
        section=None, block="b1"):
    return {"segment_type": kind, "round": rnd, "segment_index": 0, "block_id": block, "ex_id": ex_id, "set": st,
            "template_id": tid, "label": label, "station": None, "section": section, "reps": reps, "weight_kg": kg,
            "duration_seconds": dur, "distance_meters": dist, "done": done}


def _hyrox_log(items, **kw) -> dict:
    return _log(id="x_h1", planned_session_id=None, kind="hyrox", title="Engine",
                payload={"duration_seconds": 2400, "items": items}, **kw)


def test_hyrox_log_exports_its_done_exercise_sets_only():
    w = log_to_workout(_hyrox_log([
        _it("Air Squats", tid="b_air_squats", dur=20, section="warmup", block="w"),  # coach warm-up item: not exported
        _it("Run", kind="run", dist=1000, dur=290),
        _it("Wall Balls", kind="station", reps=20, kg=6),
        _it("Burpees", kind="prep", reps=10),
        _it("Goblet Squat", ex_id="e1", st=1, tid="3D0C7C75", reps=10, kg=24),
        _it("Goblet Squat", ex_id="e1", st=2, tid="3D0C7C75", reps=8, kg=24),
        _it("Push Up", ex_id="e2", tid="b_push_up", reps=15),
        _it("Goblet Squat", rnd=2, ex_id="e1", st=1, tid="3D0C7C75", reps=10, kg=24),
        _it("Goblet Squat", rnd=2, ex_id="e1", st=2, tid="3D0C7C75", reps=8, kg=24, done=False),
        _it("Push Up", rnd=2, ex_id="e2", tid="b_push_up", reps=12),
        _it("Lunge", ex_id="e3", tid="b_lunge", reps=10, done=False),  # never done: no exercise
    ]))
    assert w is not None and w.kind == "hyrox" and w.source == "app" and w.id == "x_h1"
    assert [(e.title, e.exercise_template_id) for e in w.exercises] == [("Goblet Squat", "3D0C7C75"), ("Push Up", "b_push_up")]
    squat, push = w.exercises
    assert [(s.reps, s.weight_kg) for s in squat.sets] == [(10, 24), (8, 24), (10, 24)]  # each done set, every round
    assert [s.index for s in squat.sets] == [0, 1, 2] and all(s.type == "normal" for s in squat.sets)
    assert [s.reps for s in push.sets] == [15, 12] and push.sets[0].weight_kg is None
    assert w.duration_seconds == 2400


def _blk(bid, name, section="main"):
    return {"id": bid, "name": name, "section": section, "rounds": 1, "rest_seconds": 0, "optional": True, "type": "normal"}


@pytest.mark.parametrize("name", ["Warm-up", "warm up", "WARMUP", "Run warm-up", "Cool-down", "Cool down", "cooldown"])
def test_warm_up_and_cool_down_blocks_never_count_by_their_name(name):
    log = _hyrox_log([_it("Air Squats", ex_id="e1", tid="b_air_squats", reps=20, block="w"),
                      _it("Push Up", ex_id="e2", tid="b_push_up", reps=15, block="m")])
    log["payload"]["blocks"] = [_blk("w", name), _blk("m", "Workout")]
    assert [e.title for e in log_to_workout(log).exercises] == ["Push Up"]


@pytest.mark.parametrize("section", ["warmup", "cooldown"])
def test_warm_up_and_cool_down_blocks_never_count_by_their_section(section):
    log = _hyrox_log([_it("Air Squats", ex_id="e1", tid="b_air_squats", reps=20, block="w")])
    log["payload"]["blocks"] = [_blk("w", "Prime", section)]
    assert log_to_workout(log) is None


@pytest.mark.parametrize("name", ["Workout", "Strength", "Upper body", "Warmth drills"])
def test_other_blocks_count(name):
    log = _hyrox_log([_it("Push Up", ex_id="e2", tid="b_push_up", reps=15, block="m")])
    log["payload"]["blocks"] = [_blk("m", name)]
    assert [e.title for e in log_to_workout(log).exercises] == ["Push Up"]


def test_hyrox_log_without_ex_ids_groups_by_block_and_name():
    w = log_to_workout(_hyrox_log([
        _it("KB Swing", rnd=1, tid="b_kb_swing", reps=15, kg=16),
        _it("KB Swing", rnd=2, tid="b_kb_swing", reps=15, kg=16),
        _it("KB Swing", rnd=1, tid="b_kb_swing", reps=20, kg=16, block="b2"),
    ]))
    assert w is not None and [(e.title, len(e.sets)) for e in w.exercises] == [("KB Swing", 2), ("KB Swing", 1)]


@pytest.mark.parametrize("items", [[], [_it("Run", kind="run", dist=1000)], [_it("Push Up", tid="b_push_up", reps=5, done=False)]])
def test_hyrox_log_without_a_done_exercise_writes_no_file(items, tmp_path):
    assert log_to_workout(_hyrox_log(items)) is None
    summary = sync_app_logs([_hyrox_log(items)], LiftingStore(tmp_path))
    assert (summary.hyrox_without_exercises, summary.skipped_not_done, summary.total_app_workouts) == (1, 0, 0)


def test_a_hyrox_payload_never_exports_strength_exercises():
    log = _hyrox_log([_it("Push Up", tid="b_push_up", reps=5)])
    log["payload"]["exercises"] = [{"template_id": "X", "title": "Stray", "sets": [_set(10, 10)]}]
    assert [e.title for e in log_to_workout(log).exercises] == ["Push Up"]


def test_hyrox_workout_file_is_tagged_and_removed_when_the_log_is_reopened(tmp_path):
    store = LiftingStore(tmp_path)
    log = _hyrox_log([_it("Push Up", ex_id="e2", tid="b_push_up", reps=15)])
    assert sync_app_logs([log], store).added == 1
    path = tmp_path / "workouts" / "2026-11" / "x_h1.yaml"
    assert "kind: hyrox" in path.read_text(encoding="utf-8")
    assert sync_app_logs([{**log, "status": "in_progress"}], store).removed == 1 and not path.exists()


def test_strength_files_carry_no_kind(tmp_path):
    store = LiftingStore(tmp_path)
    sync_app_logs([_log()], store)
    assert "kind:" not in (tmp_path / "workouts" / "2026-11" / "log_s_1.yaml").read_text(encoding="utf-8")


def test_lift_adherence_never_pairs_a_hyrox_workout_with_a_planned_lift(tmp_path):
    from types import SimpleNamespace

    store = LiftingStore(tmp_path)
    sync_app_logs([_hyrox_log([_it("Goblet Squat", ex_id="e1", tid="3D0C7C75", reps=10, kg=24)])], store)
    planned = [SimpleNamespace(date=date(2026, 11, 30), title="Legs + abs", exercises=[
        SimpleNamespace(exercise_template_id="3D0C7C75", title="Goblet Squat", sets=2, rep_range=[6, 8], load_kg=32.0)])]
    rep = adherence(planned, store.load_workouts(), week_number=1)
    assert rep.sessions[0].status == "missed" and rep.unplanned_workouts == []


def test_hyrox_strength_sets_count_in_weekly_volume_by_bank_kind(tmp_path):
    from resilio.core.lifting.analysis import weekly_volume
    from resilio.core.lifting.bank import BankExercise
    from resilio.core.lifting.catalog import build_catalog

    rows = [BankExercise(id="b_push_up", name="Push Up", primary_muscle="chest", other_muscles=["triceps"]),
            BankExercise(id="b_hip_circle", name="Hip Circles", primary_muscle="glutes", kind="mobility")]
    cat = build_catalog({r.id: r.as_template() for r in rows})
    w = log_to_workout(_hyrox_log([
        _it("Push Up", ex_id="e1", tid="b_push_up", reps=15), _it("Push Up", rnd=2, ex_id="e1", tid="b_push_up", reps=12),
        _it("Hip Circles", ex_id="e2", tid="b_hip_circle", dur=30),
    ]))
    rep = weekly_volume([w], cat, date(2026, 11, 30))
    sets = {g.group: g.hard_sets for g in rep.groups}
    assert sets["chest"] == 2 and sets["triceps"] == 1.0 and sets.get("glutes", 0) == 0


# ------------------------------------------------------------------ gate signals


def test_week_signals_missed_flagged_notes_in_window():
    logs = [
        _log(),
        _log(id="log_h_1", planned_session_id="h_1", date="2026-12-02", kind="hyrox", status="missed",
             notes="Gym closed", flag_for_coach=False),
        _log(id="log_w_1", planned_session_id="w_1", date="2026-12-03", kind="run", status="done",
             notes="Calf tight, cut short", flag_for_coach=True),
        _log(id="x_1", planned_session_id=None, date="2026-12-04", status="done", notes=""),
        _log(id="log_s_9", planned_session_id="s_9", date="2026-12-04", status="missed", deleted=True),
        _log(id="log_s_0", planned_session_id="s_0", date="2026-11-23", status="missed"),
    ]
    sig = week_signals(logs, date(2026, 11, 30), date(2026, 12, 5))
    assert [s.log_id for s in sig.missed] == ["log_h_1"] and sig.missed_planned_ids == ["h_1"]
    assert [s.log_id for s in sig.flagged] == ["log_w_1"]
    assert [s.log_id for s in sig.notes] == ["log_s_1", "log_h_1", "log_w_1"]
    assert sig.done_planned_ids == ["s_1", "w_1"]  # an extra session has no planned id


def test_week_signals_ignore_self_planned_sessions():
    logs = [_log(id="x_p", planned_session_id=None, date="2026-12-02", title="Push", status="planned",
                 flag_for_coach=True, notes="plan note")]
    sig = week_signals(logs, date(2026, 11, 30), date(2026, 12, 6))
    assert (sig.missed, sig.flagged, sig.notes, sig.done_planned_ids) == ([], [], [], [])


# ------------------------------------------------------------------ moves (session_overrides)


def _ov(pid, new_date, **kw):
    return {"planned_session_id": pid, "new_date": new_date, "moved_at": "2026-12-01T08:00:00Z", "note": "",
            "deleted": False, **kw}


PLANNED = [
    {"id": "w_1", "kind": "run", "title": "Easy run · 3.5 km", "date": "2026-12-01"},
    {"id": "w_2", "kind": "run", "title": "Tempo run · 7 km", "date": "2026-12-05"},
    {"id": "s_1", "kind": "strength", "title": "Legs + abs", "date": "2026-11-23"},
]


def test_moved_sessions_in_window_only_real_moves():
    overrides = [
        _ov("w_1", "2026-12-02", note="too cold Tuesday"),
        _ov("w_2", "2026-12-05"),                      # moved back to its planned day: not a move
        _ov("s_1", "2026-11-24"),                      # outside the window
        _ov("gone", "2026-12-03"),                     # no longer in the plan
        _ov("w_9", "2026-12-03", deleted=True),
    ]
    moved = moved_sessions(overrides, PLANNED, date(2026, 11, 30), date(2026, 12, 6))
    assert [(m.planned_session_id, m.from_date, m.to_date, m.note) for m in moved] == [
        ("w_1", date(2026, 12, 1), date(2026, 12, 2), "too cold Tuesday")]
    assert moved[0].kind == "run" and moved[0].title == "Easy run · 3.5 km"


def test_week_signals_carry_moves_and_a_cancelled_run_is_missed_with_its_note():
    logs = [_log(id="log_w_1", planned_session_id="w_1", date="2026-12-01", kind="run", status="missed",
                 notes="too cold, -8 °C", flag_for_coach=True)]
    moved = moved_sessions([_ov("w_2", "2026-12-06")], PLANNED, date(2026, 11, 30), date(2026, 12, 6))
    sig = week_signals(logs, date(2026, 11, 30), date(2026, 12, 6), moved)
    assert sig.missed_planned_ids == ["w_1"] and sig.missed[0].notes == "too cold, -8 °C"
    assert [s.log_id for s in sig.flagged] == ["log_w_1"]
    assert [m.planned_session_id for m in sig.moved] == ["w_2"]
    assert sig.model_dump(mode="json")["moved"][0]["to_date"] == "2026-12-06"


class _MoveDb:
    def __init__(self, overrides):
        self.overrides, self.calls = overrides, []

    def select(self, table, params):
        self.calls.append((table, dict(params)))
        return self.overrides if table == "session_overrides" else [p for p in PLANNED if p["id"] in params["id"]]


def test_fetch_moves_reads_overrides_then_only_their_plan_rows():
    db = _MoveDb([_ov("w_1", "2026-12-02")])
    overrides, planned = fetch_moves(db, AID)
    assert [p["id"] for p in planned] == ["w_1"]
    assert db.calls[0][1]["deleted"] == "is.false" and db.calls[1][1]["id"] == 'in.("w_1")'
    assert fetch_moves(_MoveDb([]), AID) == ([], [])


def test_week_signals_read_watch_logs_like_any_other_source():
    """A HYROX session logged by the Garmin watch (source=watch, payload = the watch body) counts as done on
    its planned id, and its notes / flag are read like an app log's."""
    watch = _log(
        id="log_h_7", planned_session_id="h_7", date="2026-12-02", kind="hyrox", title="HYROX intervals", source="watch",
        notes="", rpe=8, payload={"v": 1, "rid": "w-1", "steps": [{"i": 0, "k": "run", "n": "Run", "s": 262}]},
    )
    extra = _log(id="watch_w-2", planned_session_id="h_7", date="2026-12-02", kind="hyrox", source="watch", notes="",
                 payload={"v": 1, "rid": "w-2", "steps": []})
    sig = week_signals([watch, extra], date(2026, 11, 30), date(2026, 12, 5))
    assert sig.done_planned_ids == ["h_7", "h_7"]
    assert sig.missed == [] and sig.flagged == [] and sig.notes == []
    assert sig.model_dump(mode="json")["done_planned_ids"]  # serialises for `resilio app signals` / the gate


def test_watch_logs_never_become_lifting_workouts():
    from resilio.core.applink.logs import log_to_workout
    assert log_to_workout(_log(kind="hyrox", source="watch", payload={"v": 1, "steps": []})) is None


def test_week_signals_carry_feel_and_pain_from_the_finish_sheet():
    hard = _log(id="log_s_2", planned_session_id="s_2", date="2026-12-01", flag_for_coach=True, notes="",
                payload={"feel": "hard", "auto_flag": True, "exercises": []})
    pain = _log(id="log_s_3", planned_session_id="s_3", date="2026-12-02", flag_for_coach=True, notes="Twinge",
                payload={"feel": "right", "pain": ["knee", "hip"], "exercises": []})
    plain = _log(id="log_s_4", planned_session_id="s_4", date="2026-12-03", notes="", payload={"exercises": []})
    sig = week_signals([hard, pain, plain], date(2026, 11, 30), date(2026, 12, 5))
    assert [(s.log_id, s.feel, s.pain_areas) for s in sig.flagged] == [
        ("log_s_2", "hard", None), ("log_s_3", "right", ["knee", "hip"])]
    s4 = next(s for s in sig.done_planned_ids if s == "s_4")
    assert s4 == "s_4"


def test_watch_session_ended_early_reaches_the_coach_flagged_with_its_note():
    """watch-log: done = 0 is still a done log, flagged, note "ended early at step N" (no health word: it does not block)."""
    early = _log(id="log_h_8", planned_session_id="h_8", date="2026-12-03", kind="hyrox", source="watch", status="done",
                 flag_for_coach=True, notes="ended early at step 4", rpe=None,
                 payload={"v": 1, "done": 0, "env": "tm", "steps": [{"i": 3, "k": "amrap", "s": 300, "rounds": 2}]})
    sig = week_signals([early], date(2026, 11, 30), date(2026, 12, 5))
    assert [(s.log_id, s.notes) for s in sig.flagged] == [("log_h_8", "ended early at step 4")]
    assert sig.done_planned_ids == ["h_8"]


def test_plan_rows_use_bank_names_for_planned_exercises():
    plan = _plan()
    s = plan["weeks"][0]["strength_sessions"][0]
    s["exercises"] = [{"exercise_template_id": "H1", "title": "Goblet Squat", "sets": 3},
                      {"exercise_template_id": None, "title": "Plank", "sets": 2}]
    rows = plan_rows(plan, AID, "t", None, None, bank_names={"H1": "Goblet Squats"})
    pay = next(r for r in rows["sessions"] if r["kind"] == "strength")["payload"]
    assert [e["title"] for e in pay["exercises"]] == ["Goblet Squats", "Plank"]
    assert s["exercises"][0]["title"] == "Goblet Squat"  # the plan dict is not modified


class BankDb:
    """Fake table: remembers rows by id; records the order of deletes and upserts."""

    def __init__(self, rows):
        self.rows = {r["id"]: dict(r) for r in rows}
        self.calls: list[tuple] = []

    def select(self, table, params):
        return [{"id": i, "name": r["name"]} for i, r in self.rows.items()]

    def delete(self, table, params):
        ids = [v.strip('"') for v in params["id"][len("in.("):-1].split(",")]
        assert params["id"].startswith("in.(") and len(ids) <= 100
        self.calls.append(("delete", ids))
        for i in ids:
            self.rows.pop(i, None)
        return len(ids)

    def upsert(self, table, rows, on_conflict):
        assert on_conflict == "id"
        names = {r["name"]: i for i, r in self.rows.items()}
        for r in rows:  # the table's unique name: a row may not take a name another id still has
            assert names.get(r["name"], r["id"]) == r["id"], f"unique name {r['name']}"
            self.rows[r["id"]] = r
            names[r["name"]] = r["id"]
        self.calls.append(("upsert", len(rows)))
        return len(rows)


def _bx(i, name):
    from resilio.core.lifting.bank import BankExercise

    return BankExercise(id=i, name=name)


def test_push_bank_removes_stale_and_renamed_rows_before_upserting():
    from resilio.core.applink.push import push_bank

    db = BankDb([{"id": "H1", "name": "Devil Press"}, {"id": "H2", "name": "Gone"},
                 {"id": "H3", "name": "Goblet Squat"}])
    rep = push_bank(db, [_bx("b_devil-press", "Devil Press"), _bx("H3", "Goblet Squats")], now="t")
    assert db.calls[0] == ("delete", ["H1", "H2", "H3"]) and db.calls[-1] == ("upsert", 2)
    assert set(db.rows) == {"b_devil-press", "H3"} and db.rows["H3"]["name"] == "Goblet Squats"
    assert rep == {"upserted": 2, "removed": 2}  # H3 is rewritten, not removed


def test_push_bank_unchanged_rows_are_not_deleted():
    from resilio.core.applink.push import push_bank

    db = BankDb([{"id": "H1", "name": "Goblet Squats"}])
    push_bank(db, [_bx("H1", "Goblet Squats")], now="t")
    assert db.calls == [("upsert", 1)]


def test_push_bank_deletes_in_chunks_of_100():
    from resilio.core.applink.push import push_bank

    db = BankDb([{"id": f"b_{i}", "name": f"Old {i}"} for i in range(250)])
    rep = push_bank(db, [_bx("H1", "New")], now="t")
    assert [len(c[1]) for c in db.calls if c[0] == "delete"] == [100, 100, 50]
    assert rep["removed"] == 250


def test_push_bank_refuses_an_empty_bank():
    from resilio.core.applink.push import push_bank

    db = BankDb([{"id": "H1", "name": "Goblet Squats"}])
    with pytest.raises(ValueError, match="empty"):
        push_bank(db, [], now="t")
    assert db.calls == []


def test_in_list_escapes_backslash_and_quote():
    from resilio.core.applink.client import _in

    assert _in(['a"b', "c\\"]) == 'in.("a\\"b","c\\\\")'
