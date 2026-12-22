# Exercise bank — Part 1: the bank (build, review, Supabase, coach volume) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-optimized:subagent-driven-development (recommended) or superpowers-optimized:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Build one exercise bank (Hevy catalog + ENDUR exercises, ENDUR names first, no duplicates), publish it to a private Supabase table, and make the coach's muscle-volume count and plan push use it.
**Architecture:** Pure logic in `resilio/core/lifting/bank.py` (models, name normalising, ENDUR reader, review file, build, duplicate check). `LiftingStore` merges bank rows over the Hevy template cache, so every catalog consumer (volume, adherence, validator, dashboard) sees them. `resilio app bank draft|build|push` drives it; push uses the existing `SupabaseRest` client. App screens come in Part 2.
**Tech Stack:** Python 3.12, pydantic v2, PyYAML, typer, httpx (existing), pytest; Supabase SQL migration.
**Spec:** `docs/superpowers-optimized/specs/2026-12-22-app-exercise-bank-extra-run-plan-ahead-design.md` (§1).
**Assumptions:**
- Assumes the ENDUR extract exists at `docs/training_books/hyrox/endur-roncevic/raw` (git-ignored) — `bank build` fails clearly if not; will NOT work on a clone without it (pass `--endur`).
- Assumes `data/lifting/exercise_templates.yaml` is the Hevy catalog (synced 2026-12-22) — bank ids for Hevy exercises are those ids.
- Assumes one athlete: the bank table is readable by every signed-in user (no per-athlete rows).
- Assumes Supabase migrations are applied with `npx supabase db push` from `apps/hyrox` (linked project); if not linked, the athlete applies it (STOP step).

**Branch:** `feat/app-exercise-bank` · **Runner:** `poetry run` (do not mix with venv).

---

## File structure

| File | Responsibility |
|---|---|
| `resilio/core/lifting/bank.py` (create) | `BankExercise`, `norm_name`, ENDUR→Hevy muscle table, `read_endur`, `BankReview` + `draft_review`, `build_bank`, `check_names`, `name_index` |
| `resilio/core/lifting/store.py` (modify) | `load_hevy_templates`, `load_bank`, `save_bank`; `load_templates` = Hevy + bank |
| `resilio/core/lifting/analysis.py` (modify) | `weekly_volume(..., by_name=)` name fallback |
| `resilio/api/lifting.py` (modify) | pass the bank name index to `weekly_volume` |
| `resilio/core/applink/push.py` (modify) | `plan_rows(..., bank_names=)`: planned exercise titles = bank names; `push_bank` |
| `resilio/api/app.py` (modify) | `bank_draft`, `bank_build`, `bank_push`; `push_to_app` passes bank names |
| `resilio/cli/commands/app.py` (modify) | `resilio app bank draft|build|push` |
| `apps/hyrox/supabase/migrations/20261222000000_exercise_bank.sql` (create) | table + read-only RLS |
| `tests/unit/test_lifting_bank.py` (create) | bank logic tests |
| `tests/unit/test_applink.py` (modify) | push_bank + bank names in plan rows |
| `tests/unit/test_lifting_analysis.py` (modify) | volume with bank rows + name fallback |

Data files (git-ignored, under `data/lifting/`): `exercise_bank_review.yaml` (reviewed decisions), `exercise_bank.json` (built bank).

---

### Task 1: Bank model, name normalising, muscle conversion

**Files:**
- Create: `resilio/core/lifting/bank.py`
- Test: `tests/unit/test_lifting_bank.py`

**Security flag:** `none`

**Does NOT cover:** synonyms that normalising cannot see ("Farmer's Carry" vs "Farmers Walk") — those are links in the review file (Task 3).

- [x] **Step 1: Write failing tests**

```python
# tests/unit/test_lifting_bank.py
import pytest

from resilio.core.lifting import bank as B


def test_norm_name_merges_case_plurals_hyphens_and_deadlift_spelling():
    assert B.norm_name("Goblet Squats") == B.norm_name("goblet squat")
    assert B.norm_name("Romanian Dead Lifts") == B.norm_name("Romanian Deadlift")
    assert B.norm_name("Push-Ups") == B.norm_name("Push Up")
    assert B.norm_name("Overhead Press (Dumbbell)") != B.norm_name("Overhead Press")
    assert B.norm_name("Cross Press") == "cross press"  # 'ss' endings are not plurals


def test_split_title_returns_base_and_bracket():
    assert B.split_title("Bench Press (Barbell)") == ("Bench Press", "Barbell")
    assert B.split_title("Burpee") == ("Burpee", None)


def test_convert_muscles_maps_endur_names_to_hevy_vocabulary():
    primary, others, kind = B.convert_muscles(["Quadriceps", "Glutes", "Hip Flexors", "Abs", "Obliques"])
    assert (primary, others, kind) == ("quadriceps", ["glutes", "abdominals"], "strength")


def test_convert_muscles_stretching_and_warmup_set_the_kind():
    assert B.convert_muscles(["StretchingLegBack", "StretchingBack"]) == (None, [], "mobility")
    assert B.convert_muscles(["WarmUp"]) == (None, [], "warmup")


def test_convert_muscles_unknown_name_fails():
    with pytest.raises(B.BankError, match="Unknown ENDUR muscle 'Spleen'"):
        B.convert_muscles(["Spleen"])


def test_bank_exercise_template_counts_only_strength():
    s = B.BankExercise(id="b_x", name="X", primary_muscle="chest", other_muscles=["triceps"], kind="strength")
    m = B.BankExercise(id="b_y", name="Y", primary_muscle="hamstrings", kind="mobility")
    assert (s.as_template().primary_muscle_group, s.as_template().secondary_muscle_groups) == ("chest", ["triceps"])
    assert (m.as_template().primary_muscle_group, m.as_template().secondary_muscle_groups) == ("other", [])
```

- [x] **Step 2: Run to verify they fail**

Run: `poetry run pytest tests/unit/test_lifting_bank.py -q`
Expected: FAIL with `ModuleNotFoundError: No module named 'resilio.core.lifting.bank'`

- [x] **Step 3: Implement**

```python
# resilio/core/lifting/bank.py
"""Exercise bank: one list of exercises for the app and the coach (spec 2026-12-22).

Rows = the Hevy catalog + the ENDUR exercises of the extract. ENDUR names win; a Hevy id is
kept when Hevy has the exercise, else the id is ``b_<slug>``. Only ``kind == "strength"``
counts toward muscle volume.
"""

from __future__ import annotations

import re
from typing import Literal, Optional

from pydantic import BaseModel, Field

from resilio.schemas.lifting import ExerciseTemplate

Kind = Literal["strength", "cardio", "warmup", "mobility"]
KINDS = ("strength", "cardio", "warmup", "mobility")


class BankError(Exception):
    pass


class BankExercise(BaseModel):
    id: str
    name: str
    aliases: list[str] = Field(default_factory=list)
    primary_muscle: Optional[str] = None
    other_muscles: list[str] = Field(default_factory=list)
    equipment: list[str] = Field(default_factory=list)
    kind: Kind = "strength"

    def as_template(self) -> ExerciseTemplate:
        """The row as a catalog template: non-strength rows get no counted muscle."""
        if self.kind == "strength":
            primary, secondary = self.primary_muscle, list(self.other_muscles)
        else:
            primary, secondary = ("cardio" if self.kind == "cardio" else "other"), []
        return ExerciseTemplate(
            id=self.id, title=self.name, primary_muscle_group=primary, secondary_muscle_groups=secondary,
            equipment=(self.equipment[0].lower() if self.equipment else None), is_custom=self.id.startswith("b_"),
        )


def norm_name(s: str) -> str:
    """Compare key: case, punctuation, plurals and common spellings ignored; brackets kept as words."""
    s = s.lower().replace("&", " and ").replace("’", "'")
    s = re.sub(r"dead\s*lifts?", "deadlift", s)
    s = re.sub(r"\b(push|pull|sit|step|chin)[\s-]*ups?\b", r"\1 up", s)
    s = re.sub(r"[^a-z0-9]+", " ", s)
    words = [w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w for w in s.split()]
    return " ".join(words)


def split_title(t: str) -> tuple[str, Optional[str]]:
    m = re.match(r"^(.*?)\s*\(([^)]*)\)\s*$", t)
    return (m.group(1), m.group(2)) if m else (t, None)


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


# ENDUR muscle label -> Hevy muscle vocabulary (None = not a Hevy muscle, dropped).
ENDUR_MUSCLES: dict[str, Optional[str]] = {
    "Quadriceps": "quadriceps", "LegFront": "quadriceps", "Glutes": "glutes", "Hamstring": "hamstrings",
    "LegBack": "hamstrings", "Calves": "calves", "Back": "upper_back", "Lower Back": "lower_back",
    "Chest": "chest", "Shoulder": "shoulders", "ShoulderGirdle": "shoulders", "Triceps": "triceps",
    "Biceps": "biceps", "Abs": "abdominals", "Obliques": "abdominals", "Trapezius": "traps",
    "Forearm": "forearms", "Adductors": "adductors", "Abductors": "abductors", "Neck": "neck",
    "Hip Flexors": None, "FullBody": "full_body",
}


def convert_muscles(labels: list[str]) -> tuple[Optional[str], list[str], Kind]:
    """ENDUR muscle labels -> (primary, others, kind). Stretching* = mobility, WarmUp = warmup."""
    labels = [x.strip() for x in labels if x and x.strip()]
    if any(x.startswith("Stretching") for x in labels):
        return None, [], "mobility"
    if "WarmUp" in labels:
        return None, [], "warmup"
    out: list[str] = []
    for x in labels:
        if x not in ENDUR_MUSCLES:
            raise BankError(f"Unknown ENDUR muscle '{x}'")
        m = ENDUR_MUSCLES[x]
        if m and m not in out:
            out.append(m)
    return (out[0] if out else None), out[1:], "strength"
```

- [x] **Step 4: Run to verify they pass**

Run: `poetry run pytest tests/unit/test_lifting_bank.py -q`
Expected: PASS (6 passed)

- [x] **Step 5: Commit**

```bash
git add resilio/core/lifting/bank.py tests/unit/test_lifting_bank.py
git commit -m "feat(lifting): exercise bank model, name normalising, ENDUR muscle table"
```

---

### Task 2: Read the ENDUR exercises used in the extract

**Files:**
- Modify: `resilio/core/lifting/bank.py`
- Test: `tests/unit/test_lifting_bank.py`

**Security flag:** `none`

**Does NOT cover:** ENDUR catalog exercises never used in the extracted plans / workouts (they are not read).

- [x] **Step 1: Write failing tests** (append)

```python
import json


def _endur(tmp_path, exercises, programs=None, workouts=None, equipment=None):
    raw = tmp_path / "raw"
    (raw / "exercises").mkdir(parents=True)
    (raw / "programs").mkdir()
    (raw / "workouts").mkdir()
    (raw / "exercises" / "alex.json").write_text(json.dumps({"exercises": exercises}), encoding="utf-8")
    (raw / "equipment.json").write_text(json.dumps({"equipment": equipment or [
        {"key": "18eq", "label": "Dumbbells"}, {"key": "21eq", "label": "Mat"}]}), encoding="utf-8")
    for i, p in enumerate(programs or []):
        (raw / "programs" / f"{i}.json").write_text(json.dumps(p), encoding="utf-8")
    for i, w in enumerate(workouts or []):
        (raw / "workouts" / f"{i}.json").write_text(json.dumps(w), encoding="utf-8")
    return raw


def _part(*keys, mode=None):
    return {"exercises": [{"exercise": {"key": k}, "overrideMode": mode} for k in keys]}


def test_read_endur_keeps_used_exercises_with_uses_muscles_equipment(tmp_path):
    raw = _endur(tmp_path, [
        {"key": "a1", "title": "Goblet  Squats", "mode": "Repetitions", "groupsOfMuscles": ["Quadriceps", "Glutes"],
         "equipment": [{"key": "18eq"}]},
        {"key": "a2", "title": "Never Used", "mode": "Repetitions", "groupsOfMuscles": ["Chest"], "equipment": []},
    ], programs=[{"title": "P", "structure": [{"days": [{"workout": {"parts": [_part("a1", "a1")]}}]}]}],
       workouts=[{"title": "W", "parts": [_part("a1", mode="Seconds")]}])
    got = B.read_endur(raw)
    assert [e.title for e in got] == ["Goblet Squats"]
    e = got[0]
    assert (e.uses, e.muscles, e.equipment) == (3, ["Quadriceps", "Glutes"], ["Dumbbells"])
    assert e.modes == {"Repetitions": 2, "Seconds": 1}


def test_read_endur_merges_same_title_from_two_catalogs(tmp_path):
    raw = _endur(tmp_path, [
        {"key": "a1", "title": "Plank", "mode": "Seconds", "groupsOfMuscles": ["Abs"], "equipment": []},
        {"key": "m1", "title": "Plank", "mode": "Seconds", "groupsOfMuscles": ["Abs"], "equipment": []},
    ], workouts=[{"title": "W", "parts": [_part("a1", "m1")]}])
    got = B.read_endur(raw)
    assert len(got) == 1 and got[0].uses == 2 and got[0].keys == ["a1", "m1"]


def test_read_endur_missing_folder_fails_clearly(tmp_path):
    with pytest.raises(B.BankError, match="ENDUR extract not found"):
        B.read_endur(tmp_path / "nope")
```

- [x] **Step 2: Run to verify they fail**

Run: `poetry run pytest tests/unit/test_lifting_bank.py -q -k read_endur`
Expected: FAIL with `AttributeError: module 'resilio.core.lifting.bank' has no attribute 'read_endur'`

- [x] **Step 3: Implement** (append to `bank.py`)

```python
import json
from collections import Counter
from pathlib import Path


class EndurExercise(BaseModel):
    title: str
    keys: list[str] = Field(default_factory=list)
    muscles: list[str] = Field(default_factory=list)
    equipment: list[str] = Field(default_factory=list)
    uses: int = 0
    modes: dict[str, int] = Field(default_factory=dict)


def _clean(s: Optional[str]) -> str:
    return re.sub(r"\s+", " ", (s or "").replace("\xa0", " ")).strip()


def _parts(raw: Path):
    for f in sorted((raw / "programs").glob("*.json")):
        for wk in json.loads(f.read_text(encoding="utf-8")).get("structure", []):
            for day in wk.get("days", []):
                if day.get("workout"):
                    yield from day["workout"].get("parts", [])
    for f in sorted((raw / "workouts").glob("*.json")):
        yield from json.loads(f.read_text(encoding="utf-8")).get("parts", [])


def read_endur(raw: Path) -> list[EndurExercise]:
    """ENDUR exercises used in the extracted plans / workouts, one per title, in first-seen order."""
    raw = Path(raw)
    if not (raw / "exercises").is_dir():
        raise BankError(f"ENDUR extract not found at {raw} (pass --endur)")
    cat: dict[str, dict] = {}
    for f in sorted((raw / "exercises").glob("*.json")):
        for e in json.loads(f.read_text(encoding="utf-8")).get("exercises", []):
            cat[e["key"]] = e
    equip = {q["key"]: q["label"] for q in json.loads((raw / "equipment.json").read_text(encoding="utf-8"))["equipment"]}
    by_title: dict[str, EndurExercise] = {}
    modes: dict[str, Counter] = {}
    for p in _parts(raw):
        for x in p.get("exercises", []):
            key = (x.get("exercise") or {}).get("key")
            e = cat.get(key)
            if not e:
                continue
            t = _clean(e.get("title"))
            row = by_title.get(t)
            if row is None:
                row = by_title[t] = EndurExercise(
                    title=t, muscles=[m.strip() for m in e.get("groupsOfMuscles") or []],
                    equipment=[equip.get(q["key"], q["key"]) for q in e.get("equipment") or []],
                )
                modes[t] = Counter()
            if key not in row.keys:
                row.keys.append(key)
            row.uses += 1
            modes[t][x.get("overrideMode") or e.get("mode") or "Repetitions"] += 1
    for t, row in by_title.items():
        row.modes = dict(modes[t])
    return list(by_title.values())
```

- [x] **Step 4: Run to verify they pass**

Run: `poetry run pytest tests/unit/test_lifting_bank.py -q`
Expected: PASS (9 passed)

- [x] **Step 5: Commit**

```bash
git add resilio/core/lifting/bank.py tests/unit/test_lifting_bank.py
git commit -m "feat(lifting): read the ENDUR exercises used in the extract"
```

---

### Task 3: Review file (decisions) and its draft

**Files:**
- Modify: `resilio/core/lifting/bank.py`
- Test: `tests/unit/test_lifting_bank.py`

**Security flag:** `none`

**Does NOT cover:** proposing synonym links (different wording) — the draft only links exact normalised matches with compatible equipment; the other links are written by hand and reviewed by the athlete (Task 11).

- [x] **Step 1: Write failing tests** (append)

```python
from resilio.schemas.lifting import ExerciseTemplate as T


def _hevy(*rows):
    return [T(id=i, title=t, primary_muscle_group=p, equipment=eq) for i, t, p, eq in rows]


def test_draft_links_exact_names_with_matching_equipment_and_sets_kinds():
    hevy = _hevy(("H1", "Goblet Squat", "quadriceps", "dumbbell"),
                 ("H2", "Overhead Press (Barbell)", "shoulders", "barbell"),
                 ("H3", "Overhead Press (Dumbbell)", "shoulders", "dumbbell"),
                 ("H4", "Running", "cardio", "none"))
    endur = [B.EndurExercise(title="Goblet Squats", equipment=["Dumbbells"], muscles=["Quadriceps"]),
             B.EndurExercise(title="Overhead Press", equipment=["Dumbbells"], muscles=["Shoulder"]),
             B.EndurExercise(title="Hamstring Stretch", muscles=["Hamstring"]),
             B.EndurExercise(title="Leg Swings", muscles=["WarmUp"]),
             B.EndurExercise(title="Easy Run", muscles=["Quadriceps"])]
    d = B.draft_review(hevy, endur)
    assert d.links == {"Goblet Squats": "H1", "Overhead Press": "H3"}
    # warm-up from the WarmUp label; mobility from the name when ENDUR tags a plain muscle
    assert d.kinds == {"Leg Swings": "warmup", "Hamstring Stretch": "mobility"}
    assert d.families["Run"] == ["Easy Run"]


def test_review_roundtrip_yaml(tmp_path):
    r = B.BankReview(families={"Run": ["Run", "Easy Run"]}, links={"Run": "H4"}, names={"Overhead Press": "Overhead Press (Dumbbell)"},
                     kinds={"Hamstring Stretch": "mobility"}, muscles={"Devil Press": {"primary": "shoulders", "other": ["chest"]}},
                     distinct=[["DB Standing Lunges", "Front Lunges"]])
    p = tmp_path / "review.yaml"
    B.save_review(p, r)
    assert B.load_review(p) == r


def test_review_rejects_unknown_kind(tmp_path):
    p = tmp_path / "review.yaml"
    p.write_text("kinds:\n  X: cooldown\n", encoding="utf-8")
    with pytest.raises(B.BankError, match="kind 'cooldown'"):
        B.load_review(p)
```

- [x] **Step 2: Run to verify they fail**

Run: `poetry run pytest tests/unit/test_lifting_bank.py -q -k "draft or review"`
Expected: FAIL with `AttributeError: ... has no attribute 'draft_review'`

- [x] **Step 3: Implement** (append to `bank.py`)

```python
import yaml

# Families the athlete confirmed: one exercise, the kind of effort lives in the session.
FAMILIES: dict[str, list[str]] = {
    "Run": ["Run", "Easy Run", "Prog. Run", "Tempo Run", "Trail Run", "Strides"],
    "Row": ["Row", "Power Row", "Prog. Row"],
    "Bike": ["Bike", "Easy Bike", "Tempo Bike", "Prog. Bike"],
    "SkiErg": ["SkiErg", "SkiErg Power Strokes"],
    "Walk": ["Easy Walk"],
}

# ENDUR equipment label -> Hevy equipment / bracket word, for exact-name links.
_EQUIP_WORD = {"Dumbbells": "dumbbell", "Barbell": "barbell", "Kettlebell": "kettlebell", "Cable Pull": "cable",
               "Dual Cable Pull": "cable", "Smith Machine": "smith machine", "Med Ball": "medicine ball",
               "Resistance Band": "band", "Sandbag": "sandbag", "TRX": "suspension", "Weight Plate": "plate"}


# Name words that make an ENDUR exercise mobility work (never counted). Reviewed by the athlete in Task 11.
_MOBILITY_WORDS = re.compile(r"\b(stretch|rolling|release|mobility|split|pose|bend|twist)\b", re.I)


class BankReview(BaseModel):
    families: dict[str, list[str]] = Field(default_factory=dict)   # bank name -> ENDUR names merged into it
    links: dict[str, str] = Field(default_factory=dict)            # ENDUR/family name -> Hevy template id
    names: dict[str, str] = Field(default_factory=dict)            # ENDUR/family name -> display name override
    kinds: dict[str, str] = Field(default_factory=dict)            # ENDUR/family name -> kind override
    muscles: dict[str, dict] = Field(default_factory=dict)         # name -> {"primary": x, "other": [..]}
    distinct: list[list[str]] = Field(default_factory=list)        # reviewed near pairs that stay separate


def load_review(path: Path) -> BankReview:
    data = yaml.safe_load(Path(path).read_text(encoding="utf-8")) or {}
    r = BankReview.model_validate(data)
    for n, k in r.kinds.items():
        if k not in KINDS:
            raise BankError(f"{n}: kind '{k}' is not one of {', '.join(KINDS)}")
    return r


def save_review(path: Path, r: BankReview) -> None:
    Path(path).write_text(yaml.safe_dump(r.model_dump(), sort_keys=True, allow_unicode=True), encoding="utf-8")


def draft_review(hevy: list[ExerciseTemplate], endur: list[EndurExercise]) -> BankReview:
    """First review file: confirmed families, exact-name links with compatible equipment, warm-up / mobility kinds."""
    titles = {e.title for e in endur}
    fam = {f: [m for m in ms if m in titles] for f, ms in FAMILIES.items()}
    fam = {f: ms for f, ms in fam.items() if ms}
    in_family = {m for ms in fam.values() for m in ms}
    idx: dict[str, list[ExerciseTemplate]] = {}
    for t in hevy:
        idx.setdefault(norm_name(split_title(t.title)[0]), []).append(t)
    links: dict[str, str] = {}
    kinds: dict[str, str] = {}
    for e in endur:
        if e.title in in_family:
            continue
        _, _, kind = convert_muscles(e.muscles)
        if kind == "strength" and _MOBILITY_WORDS.search(e.title):
            kind = kinds[e.title] = "mobility"  # ENDUR often tags stretches with a plain muscle ("Hamstring")
        if kind != "strength":
            if kind == "warmup":
                kinds[e.title] = kind
            continue  # mobility is derived from the muscles at build time
        base, bracket = split_title(e.title)
        cands = idx.get(norm_name(base), [])
        words = {_EQUIP_WORD[q] for q in e.equipment if q in _EQUIP_WORD}
        if bracket:
            words.add(bracket.lower())
        exact = [t for t in cands if (split_title(t.title)[1] or "").lower() in words]
        plain = [t for t in cands if split_title(t.title)[1] is None]
        pick = exact[0] if len(exact) == 1 else (cands[0] if len(cands) == 1 else (plain[0] if len(plain) == 1 and not words else None))
        if pick is not None:
            links[e.title] = pick.id
    return BankReview(families=fam, links=links, kinds=kinds)
```

- [x] **Step 4: Run to verify they pass**

Run: `poetry run pytest tests/unit/test_lifting_bank.py -q`
Expected: PASS (12 passed)

- [x] **Step 5: Commit**

```bash
git add resilio/core/lifting/bank.py tests/unit/test_lifting_bank.py
git commit -m "feat(lifting): exercise bank review file and draft"
```

---

### Task 4: Build the bank rows

**Files:**
- Modify: `resilio/core/lifting/bank.py`
- Test: `tests/unit/test_lifting_bank.py`

**Security flag:** `none`

**Does NOT cover:** duplicate detection (Task 5 runs after build).

- [x] **Step 1: Write failing tests** (append)

```python
def _build(hevy, endur, **review):
    return {r.name: r for r in B.build_bank(hevy, endur, B.BankReview(**review))}


def test_linked_endur_name_wins_keeps_hevy_id_and_adds_hevy_title_as_alias():
    hevy = _hevy(("H1", "Goblet Squat", "quadriceps", "dumbbell"))
    rows = _build(hevy, [B.EndurExercise(title="Goblet Squats", equipment=["Dumbbells"], muscles=["Quadriceps"])],
                  links={"Goblet Squats": "H1"})
    r = rows["Goblet Squats"]
    assert (r.id, r.aliases, r.primary_muscle, r.equipment) == ("H1", ["Goblet Squat"], "quadriceps", ["Dumbbells"])
    assert "Goblet Squat" not in rows


def test_equipment_bracket_of_the_hevy_title_is_added_to_the_endur_name():
    hevy = _hevy(("H3", "Overhead Press (Dumbbell)", "shoulders", "dumbbell"))
    rows = _build(hevy, [B.EndurExercise(title="Overhead Press", equipment=["Dumbbells"], muscles=["Shoulder"])],
                  links={"Overhead Press": "H3"})
    assert rows["Overhead Press (Dumbbell)"].id == "H3"


def test_family_becomes_one_exercise_with_members_as_aliases():
    hevy = _hevy(("H4", "Running", "cardio", "none"))
    endur = [B.EndurExercise(title=t, muscles=["Quadriceps"]) for t in ("Run", "Easy Run", "Tempo Run")]
    rows = _build(hevy, endur, families={"Run": ["Run", "Easy Run", "Tempo Run"]}, links={"Run": "H4"})
    r = rows["Run"]
    assert (r.id, r.kind) == ("H4", "cardio")
    assert r.aliases == ["Running", "Easy Run", "Tempo Run"]


def test_endur_only_exercise_gets_own_id_and_converted_muscles():
    rows = _build([], [B.EndurExercise(title="Devil Press", equipment=["Dumbbells"], muscles=["Chest", "Triceps", "Back", "Shoulder"])])
    r = rows["Devil Press"]
    assert (r.id, r.primary_muscle, r.other_muscles, r.kind) == ("b_devil-press", "chest", ["triceps", "upper_back", "shoulders"], "strength")


def test_review_overrides_name_muscles_and_kind():
    rows = _build([], [B.EndurExercise(title="Thrusters", equipment=["Dumbbells"], muscles=["Quadriceps", "Glutes"]),
                       B.EndurExercise(title="Butt Kicks", muscles=["Hamstring", "Calves"])],
                  names={"Thrusters": "Thrusters (Dumbbell)"},
                  muscles={"Thrusters": {"primary": "quadriceps", "other": ["glutes", "shoulders"]}},
                  kinds={"Butt Kicks": "warmup"})
    assert rows["Thrusters (Dumbbell)"].other_muscles == ["glutes", "shoulders"]
    assert rows["Thrusters (Dumbbell)"].id == "b_thrusters-dumbbell"
    assert rows["Butt Kicks"].kind == "warmup"


def test_stretch_is_mobility_without_counted_muscles():
    r = _build([], [B.EndurExercise(title="Forward Bend", muscles=["StretchingLegBack"])])["Forward Bend"]
    assert (r.kind, r.primary_muscle) == ("mobility", None)


def test_hevy_rows_without_endur_keep_their_title_and_muscles():
    hevy = [T(id="H9", title="Hip Thrust (Barbell)", primary_muscle_group="glutes", secondary_muscle_groups=["hamstrings"], equipment="barbell")]
    r = _build(hevy, [])["Hip Thrust (Barbell)"]
    assert (r.id, r.other_muscles, r.equipment, r.kind) == ("H9", ["hamstrings"], ["Barbell"], "strength")


def test_two_endur_exercises_linked_to_one_hevy_id_fail():
    hevy = _hevy(("H5", "Lunge (Dumbbell)", "quadriceps", "dumbbell"))
    endur = [B.EndurExercise(title="Front Lunges", muscles=["Quadriceps"]), B.EndurExercise(title="DB Standing Lunges", muscles=["Quadriceps"])]
    with pytest.raises(B.BankError, match="both linked to H5"):
        B.build_bank(hevy, endur, B.BankReview(links={"Front Lunges": "H5", "DB Standing Lunges": "H5"}))


def test_link_to_unknown_hevy_id_fails():
    with pytest.raises(B.BankError, match="unknown Hevy id 'NOPE'"):
        B.build_bank([], [B.EndurExercise(title="X", muscles=["Chest"])], B.BankReview(links={"X": "NOPE"}))
```

- [x] **Step 2: Run to verify they fail**

Run: `poetry run pytest tests/unit/test_lifting_bank.py -q -k "build or linked or bracket or family or endur_only or overrides or stretch or hevy_rows or unknown_hevy"`
Expected: FAIL with `AttributeError: ... has no attribute 'build_bank'`

- [x] **Step 3: Implement** (append to `bank.py`)

```python
def _hevy_row(t: ExerciseTemplate) -> BankExercise:
    eq = [] if not t.equipment or t.equipment == "none" else [t.equipment.replace("_", " ").title()]
    return BankExercise(
        id=t.id, name=t.title, primary_muscle=t.primary_muscle_group, other_muscles=list(t.secondary_muscle_groups),
        equipment=eq, kind="cardio" if t.primary_muscle_group == "cardio" else "strength",
    )


def _with_bracket(name: str, hevy_title: str) -> str:
    bracket = split_title(hevy_title)[1]
    return f"{name} ({bracket})" if bracket and split_title(name)[1] is None else name


def build_bank(hevy: list[ExerciseTemplate], endur: list[EndurExercise], review: BankReview) -> list[BankExercise]:
    rows: dict[str, BankExercise] = {t.id: _hevy_row(t) for t in hevy}
    member_of = {m: f for f, ms in review.families.items() for m in ms}
    groups: dict[str, list[EndurExercise]] = {}
    for e in endur:
        groups.setdefault(member_of.get(e.title, e.title), []).append(e)
    linked_by: dict[str, str] = {}
    for gname, members in groups.items():
        titles = [m.title for m in members]
        equipment = list(dict.fromkeys(q for m in members for q in m.equipment))
        hid = review.links.get(gname) or next((review.links[t] for t in titles if t in review.links), None)
        if hid is not None:
            if hid not in rows:
                raise BankError(f"{gname}: unknown Hevy id '{hid}'")
            if hid in linked_by:
                raise BankError(f"'{linked_by[hid]}' and '{gname}' are both linked to {hid}: ENDUR exercises stay separate")
            linked_by[hid] = gname
            row = rows[hid]
            hevy_title = row.name
            name = review.names.get(gname) or _with_bracket(gname, hevy_title)
            aliases = list(dict.fromkeys([hevy_title, *titles]))
            row = row.model_copy(update={
                "name": name, "aliases": [a for a in aliases if a != name],
                "equipment": equipment or row.equipment,
            })
        else:
            name = review.names.get(gname) or gname
            primary, others, kind = convert_muscles(members[0].muscles)
            row = BankExercise(id=f"b_{slug(name)}", name=name, aliases=[t for t in titles if t != name],
                               primary_muscle=primary, other_muscles=others, equipment=equipment, kind=kind)
            if row.id in rows:
                raise BankError(f"Two exercises would get the id {row.id}")
        over = review.muscles.get(gname)
        if over:
            row = row.model_copy(update={"primary_muscle": over.get("primary"), "other_muscles": list(over.get("other") or [])})
        if gname in review.kinds:
            row = row.model_copy(update={"kind": review.kinds[gname]})
        rows[row.id] = row
    return sorted(rows.values(), key=lambda r: r.name.lower())
```

- [x] **Step 4: Run to verify they pass**

Run: `poetry run pytest tests/unit/test_lifting_bank.py -q`
Expected: PASS (21 passed)

- [x] **Step 5: Commit**

```bash
git add resilio/core/lifting/bank.py tests/unit/test_lifting_bank.py
git commit -m "feat(lifting): build the exercise bank (ENDUR names first, families, own ids)"
```

---

### Task 5: One name per exercise (duplicate and near-duplicate check) + name index

**Files:**
- Modify: `resilio/core/lifting/bank.py`
- Test: `tests/unit/test_lifting_bank.py`

**Security flag:** `none`

**Does NOT cover:** two names for the same movement that look nothing alike ("Farmer's Carry" / "Farmers Walk") — caught only by the athlete's review of the link list (Task 11).

- [x] **Step 1: Write failing tests** (append)

```python
def _row(i, name, *aliases):
    return B.BankExercise(id=i, name=name, aliases=list(aliases))


def test_same_normalised_name_fails():
    with pytest.raises(B.BankError, match="'Goblet Squat' and 'Goblet Squats'"):
        B.check_names([_row("a", "Goblet Squat"), _row("b", "Goblet Squats")], [])


def test_near_names_fail_unless_reviewed_as_distinct():
    assert B.near_pairs([_row("a", "Front Lunges"), _row("b", "Front Lunge Jumps")]) == []  # ratio 0.74: not near
    with pytest.raises(B.BankError, match="near-duplicate"):  # ratio 0.92
        B.check_names([_row("a", "Lying Twist"), _row("b", "Lying Twister")], [])
    B.check_names([_row("a", "Lying Twist"), _row("b", "Lying Twister")], [["Lying Twister", "Lying Twist"]])


def test_equipment_variants_are_allowed():
    B.check_names([_row("a", "Bench Press (Barbell)"), _row("b", "Bench Press (Dumbbell)"), _row("c", "Bench Press")], [])


def test_alias_pointing_to_two_exercises_fails():
    with pytest.raises(B.BankError, match="alias 'Running'"):
        B.check_names([_row("a", "Run", "Running"), _row("b", "Jog", "Running")], [])


def test_name_index_finds_names_and_aliases():
    idx = B.name_index([_row("H4", "Run", "Running", "Easy Run"), _row("b_x", "Devil Press")])
    assert idx[B.norm_name("easy runs")] == "H4" and idx[B.norm_name("Devil Press")] == "b_x"
```

- [x] **Step 2: Run to verify they fail**

Run: `poetry run pytest tests/unit/test_lifting_bank.py -q -k "normalised or near or variants or alias or name_index"`
Expected: FAIL with `AttributeError: ... has no attribute 'check_names'`

- [x] **Step 3: Implement** (append to `bank.py`)

```python
import difflib

NEAR = 0.9


def near_pairs(rows: list[BankExercise]) -> list[tuple[str, str]]:
    """Name pairs that look alike (ratio >= NEAR) and are not two equipment versions of one movement."""
    keyed = [(norm_name(r.name), r.name) for r in rows]
    out = []
    for i, (a, an) in enumerate(keyed):
        for b, bn in keyed[i + 1:]:
            ba, bb = split_title(an), split_title(bn)
            if norm_name(ba[0]) == norm_name(bb[0]) and ba[1] != bb[1]:
                continue  # Bench Press (Barbell) / Bench Press (Dumbbell) / Bench Press
            if a != b and difflib.SequenceMatcher(None, a, b).ratio() >= NEAR:
                out.append((an, bn))
    return out


def check_names(rows: list[BankExercise], distinct: list[list[str]]) -> None:
    seen: dict[str, str] = {}
    for r in rows:
        k = norm_name(r.name)
        if k in seen:
            raise BankError(f"'{seen[k]}' and '{r.name}' are the same name: merge them or rename one")
        seen[k] = r.name
    ok = {frozenset(p) for p in distinct}
    bad = [p for p in near_pairs(rows) if frozenset(p) not in ok]
    if bad:
        raise BankError("near-duplicate names (merge, rename, or add to `distinct`): "
                        + "; ".join(f"{a} / {b}" for a, b in bad))
    owner: dict[str, str] = {}
    for r in rows:
        for a in r.aliases:
            k = norm_name(a)
            if k in seen and seen[k] != r.name:
                raise BankError(f"alias '{a}' of '{r.name}' is the name of '{seen[k]}'")
            if owner.get(k, r.id) != r.id:
                raise BankError(f"alias '{a}' points to two exercises")
            owner[k] = r.id


def name_index(rows: list[BankExercise]) -> dict[str, str]:
    """normalised name or alias -> bank id."""
    idx: dict[str, str] = {}
    for r in rows:
        for n in (r.name, *r.aliases):
            idx.setdefault(norm_name(n), r.id)
    return idx
```

- [x] **Step 4: Run to verify they pass**

Run: `poetry run pytest tests/unit/test_lifting_bank.py -q`
Expected: PASS (26 passed)

- [x] **Step 5: Commit**

```bash
git add resilio/core/lifting/bank.py tests/unit/test_lifting_bank.py
git commit -m "feat(lifting): exercise bank name checks and name index"
```

---

### Task 6: Store — bank file, templates = Hevy + bank

**Files:**
- Modify: `resilio/core/lifting/store.py`
- Test: `tests/unit/test_lifting_bank.py`

**Security flag:** `none`

**Does NOT cover:** Hevy template sync (`save_templates` still writes Hevy only; the bank is rebuilt by `resilio app bank build`).

- [x] **Step 1: Write failing tests** (append)

```python
from resilio.core.lifting.store import LiftingStore


def test_store_templates_are_hevy_plus_bank_with_bank_winning(tmp_path):
    s = LiftingStore(tmp_path)
    s.save_templates([T(id="H1", title="Goblet Squat", primary_muscle_group="quadriceps")])
    assert set(s.load_templates()) == {"H1"}  # no bank file: unchanged
    s.save_bank([B.BankExercise(id="H1", name="Goblet Squats", primary_muscle="quadriceps"),
                 B.BankExercise(id="b_devil-press", name="Devil Press", primary_muscle="chest")])
    t = s.load_templates()
    assert t["H1"].title == "Goblet Squats" and t["b_devil-press"].primary_muscle_group == "chest"
    assert set(s.load_hevy_templates()) == {"H1"} and s.load_hevy_templates()["H1"].title == "Goblet Squat"
    assert [r.name for r in s.load_bank()] == ["Goblet Squats", "Devil Press"]
```

- [x] **Step 2: Run to verify it fails**

Run: `poetry run pytest tests/unit/test_lifting_bank.py -q -k store`
Expected: FAIL with `AttributeError: 'LiftingStore' object has no attribute 'save_bank'`

- [x] **Step 3: Implement** — in `resilio/core/lifting/store.py`, add `exercise_bank.json` to the module docstring list and replace the templates block:

```python
    # ----------------------------------------------------------- templates

    def save_templates(self, templates: list[ExerciseTemplate]) -> None:
        _dump(self.base / "exercise_templates.yaml", [t.model_dump(mode="json") for t in templates])

    def load_hevy_templates(self) -> dict[str, ExerciseTemplate]:
        """The Hevy catalog cache only (input of the bank build)."""
        data = _load(self.base / "exercise_templates.yaml") or []
        return {t["id"]: ExerciseTemplate.model_validate(t) for t in data}

    def load_templates(self) -> dict[str, ExerciseTemplate]:
        """Hevy catalog + exercise bank rows (bank name and muscles win for the same id)."""
        out = self.load_hevy_templates()
        for row in self.load_bank():
            out[row.id] = row.as_template()
        return out

    # -------------------------------------------------------- exercise bank

    def load_bank(self) -> list["BankExercise"]:
        from resilio.core.lifting.bank import BankExercise

        p = self.base / "exercise_bank.json"
        if not p.exists():
            return []
        return [BankExercise.model_validate(r) for r in json.loads(p.read_text(encoding="utf-8"))]

    def save_bank(self, rows: list["BankExercise"]) -> None:
        self.base.mkdir(parents=True, exist_ok=True)
        (self.base / "exercise_bank.json").write_text(
            json.dumps([r.model_dump() for r in rows], ensure_ascii=False, indent=1), encoding="utf-8")
```

and add `import json` to the imports.

- [x] **Step 4: Run to verify**

Run: `poetry run pytest tests/unit/test_lifting_bank.py tests/unit/test_lifting_store_sync.py tests/unit/test_lifting_api.py -q`
Expected: PASS (all; existing store/api tests unchanged because their tmp dirs have no bank file)

- [x] **Step 5: Commit**

```bash
git add resilio/core/lifting/store.py tests/unit/test_lifting_bank.py
git commit -m "feat(lifting): store keeps the exercise bank; templates = Hevy + bank"
```

---

### Task 7: Volume counts bank exercises, by id then by name

**Files:**
- Modify: `resilio/core/lifting/analysis.py`, `resilio/api/lifting.py`
- Test: `tests/unit/test_lifting_analysis.py`

**Security flag:** `none`

**Does NOT cover:** sessions logged before a name existed in the bank under a name the bank does not know (they stay "unmapped", as today).

- [x] **Step 1: Write failing tests** (append to `tests/unit/test_lifting_analysis.py`; reuse that file's workout helpers if present — the helper below is self-contained)

```python
from datetime import date, datetime, timezone

from resilio.core.lifting import bank as B
from resilio.core.lifting.analysis import weekly_volume
from resilio.core.lifting.catalog import build_catalog
from resilio.schemas.lifting import HevyWorkout


def _wk(*exs):
    return HevyWorkout.model_validate({
        "id": "w1", "title": "W", "start_time": datetime(2026, 12, 22, 10, tzinfo=timezone.utc),
        "end_time": datetime(2026, 12, 22, 11, tzinfo=timezone.utc),
        "exercises": [{"index": i, "title": t, "exercise_template_id": tid,
                       "sets": [{"index": 0, "type": "normal", "weight_kg": 20, "reps": 10}] * 3}
                      for i, (tid, t) in enumerate(exs)],
    })


def test_volume_counts_bank_only_exercise_and_skips_mobility():
    rows = [B.BankExercise(id="b_devil-press", name="Devil Press", primary_muscle="shoulders", other_muscles=["chest"]),
            B.BankExercise(id="b_forward-bend", name="Forward Bend", kind="mobility")]
    cat = build_catalog({r.id: r.as_template() for r in rows})
    rep = weekly_volume([_wk(("b_devil-press", "Devil Press"), ("b_forward-bend", "Forward Bend"))], cat, date(2026, 12, 21))
    sets = {g.group: g.hard_sets for g in rep.groups}
    assert sets["shoulders"] == 3 and sets["chest"] == 1.5
    assert "Forward Bend" not in rep.unmapped_exercises


def test_volume_matches_a_custom_name_through_the_bank_index():
    rows = [B.BankExercise(id="b_devil-press", name="Devil Press", primary_muscle="shoulders", aliases=["DB Devil Press"])]
    cat = build_catalog({r.id: r.as_template() for r in rows})
    rep = weekly_volume([_wk((None, "db devil press"))], cat, date(2026, 12, 21), by_name=B.name_index(rows))
    assert {g.group: g.hard_sets for g in rep.groups}["shoulders"] == 3
```

Before writing, open `resilio/schemas/lifting.py` (`HevyWorkout`, `HevyExercise`, `HevySet`) and `resilio/core/lifting/analysis.py` (`VolumeReport`): adjust the helper's field names (`index`, `start_time`, `is_working`, `unmapped_exercises`) to the real ones if they differ, keeping the assertions.

- [x] **Step 2: Run to verify they fail**

Run: `poetry run pytest tests/unit/test_lifting_analysis.py -q -k "bank"`
Expected: FAIL — first test fails on `Forward Bend` handling or catalog import; second with `TypeError: weekly_volume() got an unexpected keyword argument 'by_name'`

- [x] **Step 3: Implement**

In `resilio/core/lifting/analysis.py`, change the signature and the lookup:

```python
def weekly_volume(
    workouts: Iterable[HevyWorkout],
    catalog: dict[str, CatalogEntry],
    week_start: date,
    hybrid: bool = True,
    extra_sets: Optional[dict[str, float]] = None,
    by_name: Optional[dict[str, str]] = None,
) -> VolumeReport:
    """Hard (non-warm-up) sets per landmark group for the Monday-Sunday week.

    Primary group counts 1 per set, each secondary group 0.5. With ``hybrid`` the MRV is
    reduced by the landmark's ``hybrid_reduction`` (running already loads the legs).
    ``by_name`` (normalised name -> bank id) finds exercises logged without a known id.
    """
```

and replace `entry = catalog.get(ex.exercise_template_id)` with:

```python
            entry = catalog.get(ex.exercise_template_id)
            if entry is None and by_name:
                from resilio.core.lifting.bank import norm_name

                entry = catalog.get(by_name.get(norm_name(ex.title), ""))
```

In `resilio/api/lifting.py` (the volume function, both `weekly_volume(` calls), pass the index:

```python
    from resilio.core.lifting.bank import name_index

    by_name = name_index(store.load_bank())
    report = weekly_volume(workouts, catalog(), start, hybrid=hybrid, by_name=by_name)
```

and `weekly_volume(workouts, catalog(), start, hybrid=hybrid, extra_sets=hyrox["sets"], by_name=by_name)`.

- [x] **Step 4: Run to verify**

Run: `poetry run pytest tests/unit/test_lifting_analysis.py tests/unit/test_lifting_api.py tests/unit/test_lifting_cli.py -q`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add resilio/core/lifting/analysis.py resilio/api/lifting.py tests/unit/test_lifting_analysis.py
git commit -m "feat(lifting): muscle volume counts bank exercises, by id then by name"
```

---

### Task 8: App push writes bank names for planned exercises

**Files:**
- Modify: `resilio/core/applink/push.py`, `resilio/api/app.py`
- Test: `tests/unit/test_applink.py`

**Security flag:** `none`

**Does NOT cover:** HYROX station names and run titles (not exercises of the bank).

- [x] **Step 1: Write failing test** (append to `tests/unit/test_applink.py`; `_plan()` and `AID` are that file's helpers)

```python
from resilio.core.applink.push import plan_rows


def test_plan_rows_use_bank_names_for_planned_exercises():
    plan = _plan()
    s = plan["weeks"][0]["strength_sessions"][0]
    s["exercises"] = [{"exercise_template_id": "H1", "title": "Goblet Squat", "sets": 3},
                      {"exercise_template_id": None, "title": "Plank", "sets": 2}]
    rows = plan_rows(plan, AID, "t", None, None, bank_names={"H1": "Goblet Squats"})
    pay = next(r for r in rows["sessions"] if r["kind"] == "strength")["payload"]
    assert [e["title"] for e in pay["exercises"]] == ["Goblet Squats", "Plank"]
    assert s["exercises"][0]["title"] == "Goblet Squat"  # the plan dict is not modified
```

If `_plan()` has no `strength_sessions` in week 1, add one in the test: `plan["weeks"][0]["strength_sessions"] = [{"id": "s_1", "date": "2026-11-30", "title": "Lift", "exercises": []}]` before taking `s`.

- [x] **Step 2: Run to verify it fails**

Run: `poetry run pytest tests/unit/test_applink.py -q -k bank_names`
Expected: FAIL with `TypeError: plan_rows() got an unexpected keyword argument 'bank_names'`

- [x] **Step 3: Implement** — in `resilio/core/applink/push.py`:

```python
def _bank_named(s: dict, bank_names: Optional[dict[str, str]]) -> dict:
    """Copy of a strength session whose exercise titles are the bank names (by template id)."""
    if not bank_names or not s.get("exercises"):
        return s
    return {**s, "exercises": [
        {**e, "title": bank_names.get(e.get("exercise_template_id") or "", e.get("title"))} for e in s["exercises"]
    ]}
```

add `bank_names: Optional[dict[str, str]] = None` as the last parameter of `plan_rows`, and in its strength loop use `s = _bank_named(s, bank_names)` before building the row. Add the same parameter to `push_plan` and pass it to `plan_rows(plan, athlete_id, stamp, weeks, race_run_pace, bank_names=bank_names)`.

In `resilio/api/app.py` `push_to_app`, before calling `push_plan`, build the names and pass them:

```python
        bank_names = {r.id: r.name for r in _store().load_bank()}
```

(`_store()` is the LiftingStore helper at line ~58 of `resilio/api/app.py`; pass `bank_names=bank_names` to `push_plan`.)

- [x] **Step 4: Run to verify**

Run: `poetry run pytest tests/unit/test_applink.py tests/unit/test_app_api_cli.py -q`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add resilio/core/applink/push.py resilio/api/app.py tests/unit/test_applink.py
git commit -m "feat(applink): plan push uses exercise bank names"
```

---

### Task 9: Supabase table + push of the bank

**Files:**
- Create: `apps/hyrox/supabase/migrations/20261222000000_exercise_bank.sql`
- Modify: `resilio/core/applink/push.py`
- Test: `tests/unit/test_applink.py`

**Security flag:** `security` (new table: read for signed-in users only, writes service role only)

**Does NOT cover:** per-athlete banks (one shared, read-only bank).

- [x] **Step 1: Write failing test** (append to `tests/unit/test_applink.py`)

```python
from resilio.core.applink.push import push_bank
from resilio.core.lifting.bank import BankExercise


def test_push_bank_upserts_rows_and_removes_the_others():
    db = FakeDb()
    rows = [BankExercise(id="H1", name="Goblet Squats", primary_muscle="quadriceps"),
            BankExercise(id="b_devil-press", name="Devil Press", kind="strength")]
    rep = push_bank(db, rows, now="t")
    assert ("upsert", "exercise_bank", 2, "id") in db.calls
    delete = next(c for c in db.calls if c[0] == "delete")
    assert delete[1] == "exercise_bank" and delete[2] == {"id": 'not.in.("H1","b_devil-press")'}
    assert rep == {"upserted": 2, "removed": 0}
```

- [x] **Step 2: Run to verify it fails**

Run: `poetry run pytest tests/unit/test_applink.py -q -k push_bank`
Expected: FAIL with `ImportError: cannot import name 'push_bank'`

- [x] **Step 3: Implement**

`resilio/core/applink/push.py` (append):

```python
def push_bank(db: SupabaseRest, rows: list, now: Optional[str] = None) -> dict[str, int]:
    """Upsert the exercise bank; rows no longer in it are removed (the app only reads it)."""
    stamp = now or datetime.now(timezone.utc).isoformat()
    payload = [{**r.model_dump(), "updated_at": stamp} for r in rows]
    up = db.upsert("exercise_bank", payload, "id")
    removed = db.delete("exercise_bank", {"id": "not." + _in([r.id for r in rows])}) if rows else 0
    return {"upserted": up, "removed": removed}
```

`apps/hyrox/supabase/migrations/20261222000000_exercise_bank.sql`:

```sql
-- Exercise bank (spec 2026-12-22-app-exercise-bank-extra-run-plan-ahead-design.md): one list of exercises
-- (Hevy catalog + extracted ENDUR exercises) with muscles and equipment. Written by the coach CLI
-- (`resilio app bank push`, service role); the app only reads it.

create table public.exercise_bank (
  id             text primary key,
  name           text not null unique,
  aliases        text[] not null default '{}',
  primary_muscle text,
  other_muscles  text[] not null default '{}',
  equipment      text[] not null default '{}',
  kind           text not null check (kind in ('strength', 'cardio', 'warmup', 'mobility')),
  updated_at     timestamptz not null default now()
);
revoke all on public.exercise_bank from anon, authenticated;
grant select on public.exercise_bank to authenticated;
grant all on public.exercise_bank to service_role;
alter table public.exercise_bank enable row level security;
create policy exercise_bank_read on public.exercise_bank for select to authenticated using (true);
```

- [x] **Step 4: Run to verify**

Run: `poetry run pytest tests/unit/test_applink.py -q`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add apps/hyrox/supabase/migrations/20261222000000_exercise_bank.sql resilio/core/applink/push.py tests/unit/test_applink.py
git commit -m "feat(app): exercise_bank table (read-only for the app) and bank push"
```

---

### Task 10: `resilio app bank draft | build | push`

**Files:**
- Modify: `resilio/api/app.py`, `resilio/cli/commands/app.py`
- Test: `tests/unit/test_lifting_bank.py`

**Security flag:** `none`

**Does NOT cover:** editing the review file (done by hand, then reviewed by the athlete).

- [x] **Step 1: Write failing tests** (append to `tests/unit/test_lifting_bank.py`)

```python
from resilio.api import app as app_api


def test_bank_draft_then_build_writes_the_bank(tmp_path, monkeypatch):
    s = LiftingStore(tmp_path / "lifting")
    s.save_templates([T(id="H1", title="Goblet Squat", primary_muscle_group="quadriceps", equipment="dumbbell")])
    raw = _endur(tmp_path, [{"key": "a1", "title": "Goblet Squats", "mode": "Repetitions",
                             "groupsOfMuscles": ["Quadriceps"], "equipment": [{"key": "18eq"}]}],
                 workouts=[{"title": "W", "parts": [_part("a1")]}])
    monkeypatch.setattr(app_api, "_store", lambda: s)
    d = app_api.bank_draft(endur=str(raw))
    assert not app_api.is_app_error(d) and d["links"] == 1
    assert (tmp_path / "lifting" / "exercise_bank_review.yaml").exists()
    assert app_api.is_app_error(app_api.bank_draft(endur=str(raw)))  # never overwrites a reviewed file
    b = app_api.bank_build(endur=str(raw))
    assert not app_api.is_app_error(b) and b["rows"] == 1 and b["endur_only"] == 0
    assert s.load_bank()[0].name == "Goblet Squats"


def test_bank_build_reports_name_problems_as_validation_error(tmp_path, monkeypatch):
    s = LiftingStore(tmp_path / "lifting")
    s.save_templates([T(id="H1", title="Goblet Squat", primary_muscle_group="quadriceps")])
    raw = _endur(tmp_path, [{"key": "a1", "title": "Goblet Squats", "mode": "Repetitions",
                             "groupsOfMuscles": ["Quadriceps"], "equipment": []}],
                 workouts=[{"title": "W", "parts": [_part("a1")]}])
    monkeypatch.setattr(app_api, "_store", lambda: s)
    B.save_review(tmp_path / "lifting" / "exercise_bank_review.yaml", B.BankReview())  # no link -> duplicate name
    r = app_api.bank_build(endur=str(raw))
    assert app_api.is_app_error(r) and r.error_type == "validation" and "Goblet Squat" in r.message
```

- [x] **Step 2: Run to verify they fail**

Run: `poetry run pytest tests/unit/test_lifting_bank.py -q -k "bank_draft or bank_build"`
Expected: FAIL with `AttributeError: module 'resilio.api.app' has no attribute 'bank_draft'`

- [x] **Step 3: Implement**

`resilio/api/app.py` (append; `AppError`, `_store`, `_connect`, `_err`, `AppLinkError` already exist there — check `AppError`'s field names and keep `error_type` / `message` consistent with them):

```python
# --------------------------------------------------------------- exercise bank

DEFAULT_ENDUR = "docs/training_books/hyrox/endur-roncevic/raw"


def _endur_dir(endur: Optional[str]):
    from resilio.core.config import get_repo_root

    p = Path(endur) if endur else get_repo_root() / DEFAULT_ENDUR
    return p if p.is_absolute() else get_repo_root() / p


def bank_draft(endur: Optional[str] = None) -> Union[dict, AppError]:
    """Write data/lifting/exercise_bank_review.yaml from the Hevy catalog + ENDUR extract (never overwrites)."""
    from resilio.core.lifting import bank as B

    store = _store()
    path = store.base / "exercise_bank_review.yaml"
    if path.exists():
        return AppError("validation", f"{path} exists: edit it, or delete it to start over.")
    try:
        d = B.draft_review(list(store.load_hevy_templates().values()), B.read_endur(_endur_dir(endur)))
    except B.BankError as exc:
        return AppError("validation", str(exc))
    B.save_review(path, d)
    return {"path": str(path), "links": len(d.links), "families": len(d.families), "kinds": len(d.kinds)}


def bank_build(endur: Optional[str] = None) -> Union[dict, AppError]:
    """Build data/lifting/exercise_bank.json from the Hevy catalog, the ENDUR extract and the review file."""
    from resilio.core.lifting import bank as B

    store = _store()
    path = store.base / "exercise_bank_review.yaml"
    if not path.exists():
        return AppError("not_found", f"{path} not found.", "Run: resilio app bank draft")
    try:
        review = B.load_review(path)
        rows = B.build_bank(list(store.load_hevy_templates().values()), B.read_endur(_endur_dir(endur)), review)
        B.check_names(rows, review.distinct)
    except B.BankError as exc:
        return AppError("validation", str(exc))
    store.save_bank(rows)
    return {"rows": len(rows), "endur_only": sum(r.id.startswith("b_") for r in rows),
            "not_counted": sum(r.kind != "strength" for r in rows)}


def bank_push() -> Union[dict, AppError]:
    """Upsert data/lifting/exercise_bank.json into the app's exercise_bank table."""
    from resilio.core.applink.push import push_bank

    rows = _store().load_bank()
    if not rows:
        return AppError("not_found", "No exercise bank built.", "Run: resilio app bank build")
    try:
        db, _ = _connect()
        return push_bank(db, rows)
    except AppLinkError as exc:
        return _err(exc)
```

(Add `from pathlib import Path` to the imports if missing.)

`resilio/cli/commands/app.py` (append):

```python
bank_app = typer.Typer(help="Exercise bank: Hevy catalog + ENDUR exercises, for the app and the coach")
app.add_typer(bank_app, name="bank")


@bank_app.command(name="draft")
def bank_draft_command(endur: Optional[str] = typer.Option(None, "--endur", help="ENDUR raw folder")) -> None:
    """Write data/lifting/exercise_bank_review.yaml (links, families, kinds) to review. Never overwrites."""
    r = api.bank_draft(endur=endur)
    _emit(r, "" if api.is_app_error(r) else f"Review file {r['path']}: {r['links']} links, {r['families']} families")


@bank_app.command(name="build")
def bank_build_command(endur: Optional[str] = typer.Option(None, "--endur", help="ENDUR raw folder")) -> None:
    """Build data/lifting/exercise_bank.json; fails on duplicate or unreviewed near-duplicate names."""
    r = api.bank_build(endur=endur)
    _emit(r, "" if api.is_app_error(r) else
          f"Bank: {r['rows']} exercises ({r['endur_only']} without a Hevy id, {r['not_counted']} not counted in volume)")


@bank_app.command(name="push")
def bank_push_command() -> None:
    """Write the built bank to the app (exercise_bank table)."""
    r = api.bank_push()
    _emit(r, "" if api.is_app_error(r) else f"App bank: {r['upserted']} upserted, {r['removed']} removed")
```

- [x] **Step 4: Run to verify**

Run: `poetry run pytest tests/unit/test_lifting_bank.py tests/unit/test_app_api_cli.py -q && poetry run resilio app bank --help`
Expected: PASS; help lists `draft`, `build`, `push`

- [x] **Step 5: Commit**

```bash
git add resilio/api/app.py resilio/cli/commands/app.py tests/unit/test_lifting_bank.py
git commit -m "feat(app): resilio app bank draft | build | push"
```

---

### Task 11: Real data — draft, hand review, athlete review, build (STOP for the athlete)

**Files:**
- Create (git-ignored): `data/lifting/exercise_bank_review.yaml`, `data/lifting/exercise_bank.json`
- Create (git-ignored): `docs/training_books/hyrox/endur-roncevic/bank-review.md` (what the athlete reads)

**Security flag:** `none`

**Does NOT cover:** pushing to Supabase (Task 12, after the athlete's OK).

- [x] **Step 1: Draft**

Run: `poetry run resilio app bank draft`
Expected: `Review file …/exercise_bank_review.yaml: ~32 links, 5 families`

- [x] **Step 2: Add the reviewed decisions by hand** to `data/lifting/exercise_bank_review.yaml`, from `docs/training_books/hyrox/endur-roncevic/hevy-matching-review.md` and the conversation of 2026-12-22:
  - `links` for group B (same exercise, Hevy wording): Air Squats, Back Squat, Farmer's Carry, Plank Shoulder Taps, Squat Jumps, DB Walking Lunges, Leg Raises, Step Ups, V-Ups, Weighted Pull Ups, Chin Ups, Weighted Push Ups, Lat Pulldown, Reverse Lat Pulldown, Chest Supported Row, TRX Rows, 45° Back Extension, Wtd. 45° Back Extension, Single Unders, Prog. High Knees→(merge into High Knees: add to a family `High Knees: [High Knees, Prog. High Knees]`), Front Lunges → `Lunge (Dumbbell)`; families Run/Row/Bike/SkiErg/Walk linked to Running / Rowing Machine / Cycling / Ski Erg / Walking (ids from `data/lifting/exercise_templates.yaml`).
  - Remove the wrong-equipment auto links if the draft made them: Walking Lunges (barbell ≠ Hevy bodyweight), Overhead Squats (dumbbell ≠ Hevy barbell).
  - `names`: the bracket for ENDUR-only exercises with equipment versions: Thrusters → `Thrusters (Dumbbell)`, Walking Lunges → `Walking Lunges (Barbell)`, Overhead Squats → `Overhead Squats (Dumbbell)`.
  - `muscles`: the corrected ENDUR-only rows (push movements: triceps/shoulders instead of biceps; Seated Wall Balls: shoulders + triceps).
  - `kinds`: the 8 warm-up drills → `warmup` (Butt Kicks, A-Skips, Fast Feet Drill, Leg Swings, Back / Front Shoulder
    Rolls, Standing Tap Toes, Scapula Push Ups); check every `mobility` the draft set from the name, and add the ones it
    cannot see: Downward Dog, Up Down Dog, World Greatest Stretch, 90-90 Stretch, Spine Mobility. Bird Dog stays strength.
- [x] **Step 3: Build until clean**

Run: `poetry run resilio app bank build`
Expected: `Bank: ~550 exercises (~70 without a Hevy id, ~40 not counted in volume)`. On a `validation` error, resolve each listed pair (merge = link/family; truly different = `distinct`), rebuild.

- [x] **Step 4: Write the athlete review** `docs/training_books/hyrox/endur-roncevic/bank-review.md`: every ENDUR-linked or renamed row (bank name ← Hevy title, aliases), every `distinct` pair, the ENDUR-only rows with muscles and kind. Generate it from `data/lifting/exercise_bank.json` with a short script, not by hand.

- [x] **Step 5: STOP — athlete reviews `bank-review.md`.** Apply changes to the review file, rebuild, regenerate the review, until the athlete approves. Then run the lifting volume for last week and compare:

Run: `poetry run resilio lift volume --week-start 2026-12-14`
Expected: success; no previously counted exercise disappears (compare with the same command run before Task 6 — save that output first).

---

### Task 12: Apply the migration and publish (STOP if the CLI is not linked)

**Files:** none (deployment)

**Security flag:** `security` (first write to a new production table)

- [x] **Step 1: Check the Supabase link**

Run (from `apps/hyrox`): `npx supabase migration list`
Expected: a table of local/remote migrations including `20261208000000`. If it asks to log in or link → STOP: the athlete runs `npx supabase login` / `npx supabase link` (as for the wellness migration), then continue.

- [x] **Step 2: Apply**

Run (from `apps/hyrox`): `npx supabase db push`
Expected: `Applying migration 20261222000000_exercise_bank.sql…` then `Finished supabase db push.`

- [x] **Step 3: Publish the bank**

Run: `poetry run resilio app bank push`
Expected: `App bank: ~550 upserted, 0 removed`

- [x] **Step 4: Verify read access as the app would**

Run: `poetry run python -c "from resilio.core.applink.client import connect; db,_=connect(); print(len(db.select('exercise_bank', {'select':'id'})))"`
Expected: the same row count. (Service role; the app's read path is tested in Part 2.)

- [x] **Step 5: Full test suite, then commit the plan status**

Run: `poetry run pytest tests/unit -q`
Expected: no new failures compared with `main` (note any pre-existing ones).

```bash
git add docs/superpowers-optimized/plans/2026-12-22-exercise-bank-part1-bank.md
git commit -m "docs(plan): exercise bank part 1 done"
```

---

## Result (2026-12-22)

Bank built from real data: 530 exercises (66 own ids), athlete approved; migration applied to
production; `app bank push` 530 rows; anonymous read refused (401); volume of 2026-11-23 and 11-30 identical
before/after; full unit suite 1565 passed.

## Next plans (written after Part 1 is approved on real data)

- Part 2 — app: load + cache `exercise_bank`, picker sheet (history / bank / custom) for "+ Add exercise" and "⇄ Replace", muscles from the bank (retire `muscles.json`).
- Part 3 — app: extra run (RUN in ExtraSheet, Strava or by hand).
- Part 4 — `planned` status + plan a session ahead (migration, screens, status audit incl. `applink/logs.py` and `weekly_gate.py`).
