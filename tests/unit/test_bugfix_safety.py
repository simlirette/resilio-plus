"""Bug check 2026-12-30, group 2 (safety): two injuries both stay, `resilio today` on a bad day,
pain and illness words in French and English. Made-up athlete, no network."""

import json
from datetime import date, datetime, timedelta

import pytest
import yaml
from typer.testing import CliRunner

from resilio.core.memory import load_archived_memories, load_memories, save_memory
from resilio.core.metrics import _extract_activity_flags, compute_daily_metrics
from resilio.core.repository import RepositoryIO
from resilio.schemas.memory import Memory
from resilio.schemas.plan import MasterPlan
from tests.unit.test_bugfix_numbers import metrics, put

TODAY = date.today()


@pytest.fixture
def repo(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    return RepositoryIO()


# ------------------------------------------------------------------ bug 4: a new injury never hides another one


def injury(content, tags, day=0, kind="injury_history"):
    now = datetime(2026, 6, 1) + timedelta(days=day)
    return Memory(id=f"mem_{abs(hash((content, tuple(tags), day))) % 10**9}", type=kind, content=content,
                  source="claude_code", confidence="high", created_at=now, updated_at=now, tags=tags)


@pytest.mark.parametrize("first, second", [
    (("Right knee pain on descents", ["body:knee", "status:active"]), ("Left calf strain", ["body:calf", "status:active"])),
    (("Right knee pain", ["body:knee"]), ("Left knee pain", ["body:knee"])),
    (("Douleur au genou droit", ["body:knee"]), ("Douleur au genou gauche", ["body:knee"])),
    (("Knee pain", ["body:knee", "side:right"]), ("Knee pain", ["body:knee", "side:left"])),
    (("Pain after long runs", ["body:knee"]), ("Pain after long runs", ["body:calf"])),
    (("Pain when running", ["trigger:volume"]), ("Ache when lifting", ["trigger:volume"])),
    (("Knee and calf pain", ["body:knee", "body:calf"]), ("Calf still tight", ["body:calf"])),
    # saving an old, healed injury must not close the one of today
    (("Right knee pain", ["body:knee", "status:active"]),
     ("Right knee tendinitis in 2019", ["body:knee", "year:2019", "status:resolved"])),
])
def test_two_injuries_both_stay_listed(repo, first, second):
    save_memory(injury(*first), repo)
    _, archived = save_memory(injury(*second, day=1), repo)
    assert archived is None
    assert sorted(m.content for m in load_memories(repo)) == sorted([first[0], second[0]])


@pytest.mark.parametrize("second", [
    ("Right knee pain now also on stairs", ["body:knee", "status:active"]),
    ("Right knee healed", ["body:knee", "status:resolved"]),
    ("Right knee pain", ["body:knee", "status:resolved"]),  # same words, new status
])
def test_news_about_the_same_injury_replaces_the_old_note(repo, second):
    save_memory(injury("Right knee pain", ["body:knee", "status:active"]), repo)
    save_memory(injury(*second, day=1), repo)
    kept = load_memories(repo)
    assert [(m.content, m.tags) for m in kept] == [second]
    assert len(load_archived_memories(repo)) == 1


def test_the_same_injury_said_twice_is_one_note(repo):
    for i in range(3):
        save_memory(injury("Right knee pain", ["body:knee", "status:active"], day=i), repo)
    kept = load_memories(repo)
    assert len(kept) == 1 and kept[0].occurrences == 3


def test_other_facts_are_still_replaced(repo):
    save_memory(injury("Likes easy runs", ["intensity:easy"], kind="preference"), repo)
    _, archived = save_memory(injury("Prefers easy runs under 10 km", ["intensity:easy"], day=1, kind="preference"), repo)
    assert archived is not None and len(load_memories(repo)) == 1


# ------------------------------------------------------------------ bug 6: pain and illness words

PAIN = [
    # French
    "Mal au genou droit", "Douleur au tibia", "J'ai mal au dos depuis hier", "Genou douloureux dans les descentes",
    "Ça fait mal quand je saute", "Tendinite au tendon d'Achille", "Je me suis blessé au mollet", "Entorse de la cheville",
    "J'ai couru en boitant", "Cheville enflée ce matin", "Gêne au genou gauche au km 5", "Tendon d'Achille raide au réveil",
    "Pas de douleur au repos, mais mal à la hanche en courant", "Pas mal de douleur au genou",
    "Impossible de courir sans douleur", "DOULEUR AU PIED", "J’ai mal à l’épaule", "J'ai eu mal à la fin, au genou",
    "Aucune fièvre mais douleur au mollet", "Périostite qui revient", "La douleur n'est pas partie",
    # English
    "Calf pulled", "Pulled my hamstring in the last rep", "Knee pain on the stairs", "Sharp pain in the left foot",
    "Shin splints again", "Achilles sore this morning", "My knee hurts", "Had to limp home", "Ankle swollen",
    "Rolled my ankle on a rock", "Can't run without pain", "No pain at rest but sharp pain on the descent",
    "Pain didn't go away", "The pain is not gone", "Tweaked my back", "Stress fracture suspected", "Tight Achilles",
    "No pain, knee swollen", "Hill repeats. Knee pain after.", "Knee flared up at km 8", "Pain 4/10",
    "Pain 0.5/10", "No pain and knee swollen", "No pain, sore knee", "Not only pain but swelling",
    "Je n'ai pas couru à cause d'une douleur au genou", "Pas trop mal au genou", "Pain in the first km but gone at the end",
    "Genou gonflé", "Je me suis fait mal au dos", "Chest pain at km 3",
]
ILL = [
    "Je suis malade", "Fièvre hier soir", "J'ai la grippe", "Gros rhume", "Mal de gorge", "Mal à la tête toute la journée",
    "Mal au ventre au km 3", "Enrhumé mais couru quand même", "J'ai vomi après la séance", "Je tousse depuis lundi",
    "Feeling sick", "I am ill", "Caught a cold", "Have a cold.", "Sore throat", "Fever last night", "Threw up after the race",
    "Not feeling well", "Headache all day", "No fever but coughing a lot", "Covid positive",
    "Je me sens pas bien", "Je me suis pas senti bien", "Have a cold, still ran",
]
FINE = [
    # words inside other words, weather, idioms
    "Hilly route, still felt great", "Hill repeats, chilled after", "Cold and windy", "Cold morning, great run",
    "Windchill -10, froid mais beau", "Temperature 25 degrees", "Pas mal du tout", "Pas mal comme séance", "Mal dormi",
    "J'ai eu du mal à finir", "Du mal à la fin, trop vite parti", "No pain no gain", "Entered the pain cave",
    "Du pain et de la confiture avant", "Felt sharp", "Stomach empty, easy run", "Ran the sprint, tight turns",
    "Tore through the last km", "Box jumps, painted boxes", "Séance de boîte et burpees", "Belle foule au départ",
    "J'ai tout déchiré aujourd'hui", "Injury prevention work", "Travail de prévention des blessures",
    # normal training soreness is not an injury
    "Legs sore from squats", "Quads a bit sore", "Courbatures aux jambes", "Jambes lourdes",
    # negations
    "No pain", "No knee pain today", "Ran without pain", "Pain-free all week", "Didn't hurt at all", "Knee doesn't hurt anymore",
    "No real pain, just tired", "Never felt any pain", "No pain, swelling or fever", "Knee pain is gone", "Pain: 0/10",
    "No longer painful", "Not sick anymore", "Could go heavier as long as I feel no pain", "Knee not sore",
    "Pas de douleur", "Aucune douleur", "Sans douleur", "Je n'ai pas mal au genou", "Plus aucune douleur au genou",
    "Je n'ai plus mal au dos", "Pas de douleur ni de fièvre", "Ni douleur ni gêne", "La douleur a disparu",
    "Je ne suis pas malade", "Je ne suis plus malade", "Le genou ne fait pas mal", "Douleur : 0", "Jamais eu mal au genou",
    "Pains au chocolat au ravito", "Je me sens pas mal", "Je me sens bien", "Ça ne fait plus mal", "Had a cold beer after",
    "Pneus gonflés, vélo", "Pas malade mais fatigué", "Without knee pain or swelling", "Right knee feeling OK. No pain.",
    "", "10 km en 55 min, très beau",
]


def flags(repo, text, field="private_note"):
    a = put(repo, TODAY)
    setattr(a, field, text)
    repo.write_yaml(f"data/activities/{TODAY:%Y-%m}/{TODAY}_run_0700.yaml", a)
    return _extract_activity_flags(TODAY, repo)


@pytest.mark.parametrize("text", PAIN)
def test_pain_is_read(repo, text):
    assert flags(repo, text)[0], text


@pytest.mark.parametrize("text", ILL)
def test_illness_is_read(repo, text):
    hurt, ill = flags(repo, text)
    assert ill and not hurt, text


@pytest.mark.parametrize("text", FINE)
def test_nothing_is_read_into_a_normal_note(repo, text):
    assert flags(repo, text) == ([], []), text


def test_title_like_text_and_note_are_read_apart(repo):
    a = put(repo, TODAY)
    a.description, a.private_note = "No", "pain in the knee"
    repo.write_yaml(f"data/activities/{TODAY:%Y-%m}/{TODAY}_run_0700.yaml", a)
    assert _extract_activity_flags(TODAY, repo)[0]


@pytest.mark.parametrize("text", ["Fièvre", "J'ai la grippe", "Fever", "Flu"])
def test_fever_and_flu_are_severe_in_both_languages(repo, text):
    flags(repo, text)
    m = compute_daily_metrics(TODAY, repo)
    assert m.readiness.score <= 15


@pytest.mark.parametrize("text, kind", [
    ("Knees felt great", None), ("No knee pain today", None), ("Douleur au genou droit", "injury_history"),
    ("Left ankle pain", "injury_history"),
])
def test_an_import_saves_an_injury_only_when_one_is_reported(repo, text, kind):
    from resilio.core import workflows

    a = put(repo, TODAY)
    a.private_note = text
    workflows._remember_notes(a, repo)
    assert [m.type for m in load_memories(repo)] == ([kind] if kind else [])


def test_long_notes_are_read_quickly():
    from time import perf_counter

    from resilio.core.health_words import find_health_words

    t = perf_counter()
    for text in ("no " + "left " * 1000 + "pain", "no " + "pain, " * 300, "mal " * 1000, "knee is very " * 500):
        find_health_words(text)
    assert perf_counter() - t < 5


def test_the_reviews_read_the_same_words():
    from resilio.core.analysis.weekly import detect_activity_gaps
    from resilio.core.plan import assess_monthly_completion

    def gap(note):
        return detect_activity_gaps([{"date": "2026-06-01", "notes": note}, {"date": "2026-06-20", "notes": ""}]).gaps[0].potential_cause

    assert [gap("Hilly, still great"), gap("No pain"), gap("Douleur au genou"), gap("Malade")] == [None, None, "injury", "illness"]

    def month(note):
        out = assess_monthly_completion(
            month_number=1, week_numbers=[1], planned_workouts=[{"workout_type": "easy"}],
            completed_activities=[{"type": "Run", "description": "Run", "private_note": note, "week": 1}],
            starting_ctl=20.0, ending_ctl=21.0, target_ctl=21.0, current_vdot=40.0)
        return bool(out["injury_signals"]), bool(out["illness_signals"])

    assert month("Hilly, still great, a bit tired") == (False, False)
    assert month("Mal au genou") == (True, False) and month("Fièvre") == (False, True)


# ------------------------------------------------------------------ pain said in the app reaches the daily check


def app_log(day, notes="", pain=None, status="done", **kw):
    return {"id": f"log_{day:%m%d}", "kind": "strength", "title": "Push", "status": status, "source": "app", "deleted": False,
            "date": day.isoformat(), "started_at": f"{day}T15:00:00+00:00", "ended_at": f"{day}T16:00:00+00:00", "rpe": 5,
            "notes": notes, "payload": {"duration_seconds": 3600, "exercises": [], **({"pain": pain} if pain is not None else {})}, **kw}


@pytest.fixture
def lift_sync(repo, monkeypatch):
    from resilio.api import app as app_api

    monkeypatch.setattr(app_api, "_connect", lambda: (None, "a"))

    def run(*logs):
        monkeypatch.setattr(app_api, "fetch_app_session_logs", lambda *_: list(logs))
        out = app_api.sync_app_lifting()
        assert not isinstance(out, app_api.AppError), out
    return run


@pytest.mark.parametrize("log", [
    app_log(TODAY, notes="Mal à l'épaule au développé"), app_log(TODAY, pain=["shoulder"]), app_log(TODAY, pain=[]),
    app_log(TODAY, notes="Knee pain, stopped", status="missed"),
])
def test_pain_in_the_app_lowers_readiness(repo, lift_sync, log):
    put(repo, TODAY - timedelta(days=1))
    lift_sync(log)
    m = metrics(repo, TODAY)
    assert m.readiness.injury_flag_override and m.readiness.score <= 25


def test_a_good_note_in_the_app_changes_nothing_and_a_corrected_note_is_followed(repo, lift_sync):
    put(repo, TODAY - timedelta(days=1))
    lift_sync(app_log(TODAY, notes="No pain, felt great"))
    assert not metrics(repo, TODAY).readiness.injury_flag_override
    lift_sync(app_log(TODAY, notes="Knee pain"))
    assert metrics(repo, TODAY).readiness.injury_flag_override
    lift_sync(app_log(TODAY, notes=""))
    assert not metrics(repo, TODAY).readiness.injury_flag_override


# ------------------------------------------------------------------ bug 5: `resilio today` on a bad day


def bad_day(repo, day=TODAY, acwr=None, readiness=60, plan_day=TODAY, workouts=True):
    """A plan with an interval session on ``plan_day`` and stored metrics on ``day``."""
    put(repo, day)
    compute_daily_metrics(day, repo)
    path = repo.repo_root / f"data/metrics/daily/{day}.yaml"
    m = yaml.safe_load(path.read_text(encoding="utf-8"))
    m["readiness"]["score"] = readiness
    m["acwr"] = acwr and {"acwr": acwr, "zone": "high_risk" if acwr > 1.5 else "safe", "acute_load_7d": 300,
                          "chronic_load_28d": 100, "load_spike_elevated": acwr > 1.3}
    m["acwr_available"] = acwr is not None
    path.write_text(yaml.safe_dump(m), encoding="utf-8")

    monday = plan_day - timedelta(days=plan_day.weekday())
    run = {"date": str(plan_day), "day_of_week": plan_day.weekday(), "workout_type": "intervals", "distance_km": 8.0,
           "target_rpe": 8, "week_number": 1, "pace_range": "5:00-5:10"}
    week = {"week_number": 1, "phase": "base", "start_date": str(monday), "end_date": str(monday + timedelta(days=6)),
            "target_volume_km": 8.0, "target_systemic_load_au": 100.0, "workouts": [run] if workouts else [],
            "workout_structure_hints": {
                "quality": {"max_sessions": 1, "types": ["intervals"]},
                "long_run": {"emphasis": "steady", "pct_range": [24, 30]},
                "intensity_balance": {"low_intensity_pct": 0.85}}}
    plan = {"id": "p", "created_at": str(TODAY), "goal": {"type": "10k"}, "start_date": str(monday),
            "end_date": str(monday + timedelta(days=6)), "total_weeks": 1, "phases": [], "weeks": [week],
            "starting_volume_km": 8.0, "peak_volume_km": 20.0, "constraints_applied": [], "conflict_policy": "ask_each_time"}
    (repo.repo_root / "data/plans").mkdir(parents=True, exist_ok=True)
    MasterPlan.model_validate(plan)
    (repo.repo_root / "data/plans/current_plan.yaml").write_text(yaml.safe_dump(plan), encoding="utf-8")


def today_cmd(*args):
    from resilio.cli import app

    r = CliRunner().invoke(app, ["today", *args])
    return r.exit_code, json.loads(r.stdout)


@pytest.fixture
def athlete(repo):
    from resilio.api.profile import create_profile

    p = create_profile(name="Test", age=30, max_hr=190)
    assert not hasattr(p, "error_type"), p
    return repo


def test_today_on_a_normal_day(athlete):
    bad_day(athlete, acwr=1.0)
    code, out = today_cmd()
    assert code == 0, out
    assert out["data"]["has_pending_suggestion"] is False


@pytest.mark.parametrize("acwr, readiness, words", [
    (None, 20, ["20/100"]), (1.8, 60, ["1.8"]), (1.6, 30, ["1.6", "30/100", "rest day"]),
])
def test_today_warns_and_still_shows_the_session(athlete, acwr, readiness, words):
    bad_day(athlete, acwr=acwr, readiness=readiness)
    code, out = today_cmd()
    assert code == 0, out
    assert out["data"]["workout_type"] == "intervals"
    assert out["data"]["has_pending_suggestion"] is True
    text = out["data"]["suggestion_summary"].lower()
    assert all(w in text for w in words), text
    # ACWR and readiness warn, they never block
    assert "mandatory" not in text and "your choice" in text


def test_today_uses_the_last_stored_day_and_says_so(athlete):
    day = TODAY - timedelta(days=2)
    bad_day(athlete, day=day, acwr=1.8)
    code, out = today_cmd()
    assert code == 0 and out["data"]["has_pending_suggestion"] is True
    assert str(day) in out["data"]["suggestion_summary"]


def test_today_says_when_the_numbers_are_too_old(athlete):
    bad_day(athlete, day=TODAY - timedelta(days=20), acwr=1.8)
    code, out = today_cmd()
    assert code != 0 and "sync" in out["message"].lower()


def test_a_warning_is_shown_on_a_day_without_a_run(athlete):
    bad_day(athlete, readiness=20, workouts=False)
    code, out = today_cmd()
    assert out["error_type"] == "not_found"
    assert "No workout scheduled" in out["message"] and "20/100" in out["message"]


def test_the_reason_for_a_low_readiness_is_given(athlete):
    a = put(athlete, TODAY)
    bad_day(athlete)
    a.private_note = "Mal au genou droit"
    athlete.write_yaml(f"data/activities/{TODAY:%Y-%m}/{TODAY}_run_0700.yaml", a)
    compute_daily_metrics(TODAY, athlete)
    code, out = today_cmd()
    assert code == 0 and "mal au genou" in out["data"]["suggestion_summary"].lower()


# ------------------------------------------------------------------ signs the app cannot assess: one fixed message

SIGN_TEXT = ("This app can't assess this. Don't train today and talk to a health professional. "
             "If it is happening now or getting worse, call emergency services.")
SIGNS = [
    "Chest pain at km 3", "Tight chest on the hills", "Chest felt tight", "Chest tightness", "Pressure in my chest",
    "Pain in the left side of my chest", "My chest hurts", "Chest pain is gone now", "I fainted after the race", "Nearly passed out",
    "Felt faint", "Blacked out for a second", "Heart palpitations last night", "Irregular heartbeat", "My heart skipped a beat",
    "Short of breath at rest", "Out of breath just sitting on the sofa", "Can't breathe well lying down",
    "No fever, chest pain", "At rest I was short of breath",
    "Douleur à la poitrine", "Mal à la poitrine", "Douleur thoracique", "Pression dans la poitrine", "Poitrine serrée",
    "Serrement à la poitrine", "Oppression thoracique", "Je me suis évanoui", "J'ai failli m'évanouir", "Perte de connaissance",
    "J'ai fait un malaise", "Palpitations au réveil", "Mon cœur s'emballe au repos", "Essoufflé au repos",
    "Mal à respirer allongé", "Souffle court même assis", "Pas de fièvre mais palpitations",
    "Ma poitrine me fait mal", "Serré dans la poitrine", "Ça serre dans la poitrine",
]
NO_SIGN = [
    "No chest pain", "No chest pain, palpitations or fainting", "Never fainted", "Pas de douleur à la poitrine", "Aucune palpitation",
    "Pas de malaise", "Out of breath after the intervals", "Short of breath on the last rep", "Essoufflé dans les côtes",
    "Chest press 80 kg", "Chest + back", "Chest sore from bench", "Heart rate 180", "Heart rate low at rest", "Rest 90 s, breath ok",
    "Faint trail in the forest", "Knee pain", "Chest strap slipped", "Poitrine et dos", "Pression des pneus ok",
    "Ma poitrine ne me fait pas mal", "Chest pain: 0/10", "Feeling great", "",
]


@pytest.mark.parametrize("text", SIGNS)
def test_a_warning_sign_is_read(text):
    from resilio.core.health_words import has_warning_sign

    assert has_warning_sign(text), text


@pytest.mark.parametrize("text", NO_SIGN)
def test_a_normal_note_is_no_warning_sign(text):
    from resilio.core.health_words import has_warning_sign

    assert not has_warning_sign(text), text


def note_today(repo, text):
    a = put(repo, TODAY)
    a.private_note = text
    repo.write_yaml(f"data/activities/{TODAY:%Y-%m}/{TODAY}_run_0700.yaml", a)


@pytest.mark.parametrize("text", ["Chest pain at km 3", "Je me suis évanoui", "Chest pain and fever"])
def test_the_fixed_message_replaces_all_advice_of_the_day(athlete, text):
    bad_day(athlete, acwr=1.8, readiness=20)
    note_today(athlete, text)
    code, out = today_cmd()
    assert code == 0, out
    assert out["data"]["suggestion_summary"] == SIGN_TEXT == out["message"]
    assert out["data"]["has_pending_suggestion"] is True
    shown = json.dumps(out)
    assert not any(w in shown for w in ("your choice", "easier session", "feeling fresh", "Form is good", "listen to your body"))

    m = compute_daily_metrics(TODAY, athlete)
    assert m.readiness.recommendation == SIGN_TEXT
    assert "easy effort" not in (m.readiness.override_reason or "") and "Injury" not in (m.readiness.override_reason or "")


def test_the_fixed_message_shows_without_a_run_and_without_a_plan(athlete):
    note_today(athlete, "Chest pain")
    assert SIGN_TEXT in today_cmd()[1]["message"]  # no plan, no numbers
    bad_day(athlete, workouts=False)
    note_today(athlete, "Chest pain")
    assert SIGN_TEXT in today_cmd()[1]["message"]


def test_the_message_is_for_that_day_only_and_nothing_is_kept(athlete):
    from resilio.core.workflows import _remember_notes

    day = TODAY - timedelta(days=1)
    bad_day(athlete, day=day)
    a = put(athlete, day)
    a.private_note = "Chest pain"
    athlete.write_yaml(f"data/activities/{day:%Y-%m}/{day}_run_0700.yaml", a)
    _remember_notes(a, athlete)
    assert load_memories(athlete) == []
    assert SIGN_TEXT not in json.dumps(today_cmd()[1])


def test_a_sign_written_in_the_app_shows_the_message(athlete, lift_sync):
    bad_day(athlete)
    lift_sync(app_log(TODAY, notes="Palpitations pendant la séance", status="missed"))
    assert today_cmd()[1]["data"]["suggestion_summary"] == SIGN_TEXT
