"""Exercise bank: one list of exercises for the app and the coach (spec 2026-12-22).

Rows = the Hevy catalog + the ENDUR exercises of the extract. ENDUR names win; a Hevy id is
kept when Hevy has the exercise, else the id is ``b_<slug>``. Only ``kind == "strength"``
counts toward muscle volume.
"""

from __future__ import annotations

import difflib
import json
import re
from collections import Counter
from pathlib import Path
from typing import Literal, Optional

import yaml
from pydantic import BaseModel, Field

from resilio.schemas.lifting import ExerciseTemplate

Kind = Literal["strength", "cardio", "warmup", "mobility"]
KINDS = ("strength", "cardio", "warmup", "mobility")


class BankError(Exception):
    pass


def _hevy_equipment(labels: list[str]) -> str:
    """First bank equipment label in Hevy's vocabulary ('none' without equipment)."""
    if not labels:
        return "none"
    low = labels[0].lower()
    if "machine" in low or "cable" in low:
        return "machine"
    for key, val in (
        ("dumbbell", "dumbbell"),
        ("barbell", "barbell"),
        ("kettlebell", "kettlebell"),
        ("plate", "plate"),
        ("band", "resistance_band"),
        ("trx", "suspension"),
    ):
        if key in low:
            return val
    return "other"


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
            id=self.id,
            title=self.name,
            primary_muscle_group=primary,
            secondary_muscle_groups=secondary,
            equipment=_hevy_equipment(self.equipment),
            is_custom=self.id.startswith("b_"),
        )


def norm_name(s: str) -> str:
    """Compare key: case, punctuation, plurals, spellings ignored; brackets kept as words."""
    s = s.lower().replace("&", " and ").replace("’", "'")
    s = re.sub(r"dead\s*lifts?", "deadlift", s)
    s = re.sub(r"\b(push|pull|sit|step|chin)[\s-]*ups?\b", r"\1 up", s)
    s = re.sub(r"[^a-z0-9]+", " ", s)
    words = [
        w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w for w in s.split()
    ]
    return " ".join(words)


def split_title(t: str) -> tuple[str, Optional[str]]:
    m = re.match(r"^(.*?)\s*\(([^)]*)\)\s*$", t)
    return (m.group(1), m.group(2)) if m else (t, None)


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


# ENDUR muscle label -> Hevy muscle vocabulary (None = not a Hevy muscle, dropped).
ENDUR_MUSCLES: dict[str, Optional[str]] = {
    "Quadriceps": "quadriceps",
    "LegFront": "quadriceps",
    "Glutes": "glutes",
    "Hamstring": "hamstrings",
    "LegBack": "hamstrings",
    "Calves": "calves",
    "Back": "upper_back",
    "Lower Back": "lower_back",
    "Chest": "chest",
    "Shoulder": "shoulders",
    "ShoulderGirdle": "shoulders",
    "Triceps": "triceps",
    "Biceps": "biceps",
    "Abs": "abdominals",
    "Obliques": "abdominals",
    "Trapezius": "traps",
    "Forearm": "forearms",
    "Adductors": "adductors",
    "Abductors": "abductors",
    "Neck": "neck",
    "Hip Flexors": None,
    "FullBody": "full_body",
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


class EndurExercise(BaseModel):
    title: str
    keys: list[str] = Field(default_factory=list)
    muscles: list[str] = Field(default_factory=list)
    equipment: list[str] = Field(default_factory=list)
    uses: int = 0
    modes: dict[str, int] = Field(default_factory=dict)


def _clean(s: Optional[str]) -> str:
    s = (s or "").replace("\xa0", " ").replace("\u2019", "'").replace("\u2018", "'")
    return re.sub(r"\s+", " ", s).strip()


def _parts(raw: Path):
    for f in sorted((raw / "programs").glob("*.json")):
        for wk in json.loads(f.read_text(encoding="utf-8")).get("structure", []):
            for day in wk.get("days", []):
                if day.get("workout"):
                    yield from day["workout"].get("parts", [])
    for f in sorted((raw / "workouts").glob("*.json")):
        yield from json.loads(f.read_text(encoding="utf-8")).get("parts", [])


def read_endur(raw: Path) -> list[EndurExercise]:
    """ENDUR exercises used in the extracted plans / workouts, one per title, first-seen order."""
    raw = Path(raw)
    if not (raw / "exercises").is_dir():
        raise BankError(f"ENDUR extract not found at {raw} (pass --endur)")
    cat: dict[str, dict] = {}
    for f in sorted((raw / "exercises").glob("*.json")):
        for e in json.loads(f.read_text(encoding="utf-8")).get("exercises", []):
            cat[e["key"]] = e
    equip_file = raw / "equipment.json"
    if not equip_file.exists():
        raise BankError(f"{equip_file} not found: the ENDUR extract is incomplete")
    equip_rows = json.loads(equip_file.read_text(encoding="utf-8"))["equipment"]
    equip = {q["key"]: q["label"] for q in equip_rows}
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
                    title=t,
                    muscles=[m.strip() for m in e.get("groupsOfMuscles") or []],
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


# Families the athlete confirmed: one exercise, the kind of effort lives in the session.
FAMILIES: dict[str, list[str]] = {
    "Run": ["Run", "Easy Run", "Prog. Run", "Tempo Run", "Trail Run", "Strides"],
    "Row": ["Row", "Power Row", "Prog. Row"],
    "Bike": ["Bike", "Easy Bike", "Tempo Bike", "Prog. Bike"],
    "SkiErg": ["SkiErg", "SkiErg Power Strokes"],
    "Walk": ["Easy Walk"],
}

# ENDUR equipment label -> Hevy equipment / bracket word, for exact-name links.
_EQUIP_WORD = {
    "Dumbbells": "dumbbell",
    "Barbell": "barbell",
    "Kettlebell": "kettlebell",
    "Cable Pull": "cable",
    "Dual Cable Pull": "cable",
    "Smith Machine": "smith machine",
    "Med Ball": "medicine ball",
    "Resistance Band": "band",
    "Sandbag": "sandbag",
    "TRX": "suspension",
    "Weight Plate": "plate",
}


# Name words that make an ENDUR exercise mobility work (never counted). Athlete reviews (Task 11).
_MOBILITY_WORDS = re.compile(r"\b(stretch|rolling|release|mobility|split|pose|bend|twist)\b", re.I)


class BankReview(BaseModel):
    families: dict[str, list[str]] = Field(
        default_factory=dict
    )  # bank name -> ENDUR names merged into it
    links: dict[str, str] = Field(default_factory=dict)  # ENDUR/family name -> Hevy template id
    names: dict[str, str] = Field(
        default_factory=dict
    )  # ENDUR/family name -> display name override
    kinds: dict[str, str] = Field(default_factory=dict)  # ENDUR/family name -> kind override
    muscles: dict[str, dict] = Field(default_factory=dict)  # name -> {"primary": x, "other": [..]}
    distinct: list[list[str]] = Field(
        default_factory=list
    )  # reviewed near pairs that stay separate


def load_review(path: Path) -> BankReview:
    data = yaml.safe_load(Path(path).read_text(encoding="utf-8")) or {}
    r = BankReview.model_validate(data)
    for n, k in r.kinds.items():
        if k not in KINDS:
            raise BankError(f"{n}: kind '{k}' is not one of {', '.join(KINDS)}")
    return r


def save_review(path: Path, r: BankReview) -> None:
    Path(path).write_text(
        yaml.safe_dump(r.model_dump(), sort_keys=True, allow_unicode=True), encoding="utf-8"
    )


def draft_review(hevy: list[ExerciseTemplate], endur: list[EndurExercise]) -> BankReview:
    """First review file: families, exact-name links (compatible equipment), warm-up / mobility."""
    titles = {e.title for e in endur}
    fam = {f: [m for m in ms if m in titles] for f, ms in FAMILIES.items()}
    fam = {f: ms for f, ms in fam.items() if ms}
    in_family = {m for ms in fam.values() for m in ms}
    idx: dict[str, list[ExerciseTemplate]] = {}
    for t in hevy:
        idx.setdefault(norm_name(split_title(t.title)[0]), []).append(t)
    links: dict[str, str] = {}
    kinds: dict[str, str] = {f: "cardio" for f in fam}  # runs, ergs, bike, walk: never counted
    for e in endur:
        if e.title in in_family:
            continue
        _, _, kind = convert_muscles(e.muscles)
        if kind == "strength" and _MOBILITY_WORDS.search(e.title):
            kind = kinds[
                e.title
            ] = "mobility"  # ENDUR often tags stretches with a plain muscle ("Hamstring")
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
        if len(exact) == 1:
            pick = exact[0]
        elif len(cands) == 1:
            pick = cands[0]
        elif len(plain) == 1 and not words:
            pick = plain[0]
        else:
            pick = None
        if pick is not None:
            links[e.title] = pick.id
    return BankReview(families=fam, links=links, kinds=kinds)


def _hevy_row(t: ExerciseTemplate) -> BankExercise:
    eq = [] if not t.equipment or t.equipment == "none" else [t.equipment.replace("_", " ").title()]
    return BankExercise(
        id=t.id,
        name=t.title,
        primary_muscle=t.primary_muscle_group,
        other_muscles=list(t.secondary_muscle_groups),
        equipment=eq,
        kind="cardio" if t.primary_muscle_group == "cardio" else "strength",
    )


def _with_bracket(name: str, hevy_title: str) -> str:
    bracket = split_title(hevy_title)[1]
    return f"{name} ({bracket})" if bracket and split_title(name)[1] is None else name


def build_bank(
    hevy: list[ExerciseTemplate], endur: list[EndurExercise], review: BankReview
) -> list[BankExercise]:
    for n, k in review.kinds.items():
        if k not in KINDS:
            raise BankError(f"{n}: kind '{k}' is not one of {', '.join(KINDS)}")
    rows: dict[str, BankExercise] = {t.id: _hevy_row(t) for t in hevy}
    member_of = {m: f for f, ms in review.families.items() for m in ms}
    groups: dict[str, list[EndurExercise]] = {}
    for e in endur:
        groups.setdefault(member_of.get(e.title, e.title), []).append(e)
    linked_by: dict[str, str] = {}
    for gname, members in groups.items():
        titles = [m.title for m in members]
        equipment = list(dict.fromkeys(q for m in members for q in m.equipment))
        hid = review.links.get(gname) or next(
            (review.links[t] for t in titles if t in review.links), None
        )
        if hid is not None:
            if hid not in rows:
                raise BankError(f"{gname}: unknown Hevy id '{hid}'")
            if hid in linked_by:
                raise BankError(
                    f"'{linked_by[hid]}' and '{gname}' are both linked to {hid}: "
                    "ENDUR exercises stay separate"
                )
            linked_by[hid] = gname
            row = rows[hid]
            hevy_title = row.name
            name = review.names.get(gname) or _with_bracket(gname, hevy_title)
            aliases = list(dict.fromkeys([hevy_title, *titles]))
            row = row.model_copy(
                update={
                    "name": name,
                    "aliases": [a for a in aliases if a != name],
                    "equipment": equipment or row.equipment,
                }
            )
        else:
            name = review.names.get(gname) or gname
            if not slug(name):
                raise BankError(f"'{name}' has no letters or digits: it cannot be an exercise name")
            primary, others, kind = convert_muscles(members[0].muscles)
            if gname in review.families:
                kind = "cardio"  # a family is one cardio exercise (run, row, bike, ski, walk)
            row = BankExercise(
                id=f"b_{slug(name)}",
                name=name,
                aliases=[t for t in titles if t != name],
                primary_muscle=primary,
                other_muscles=others,
                equipment=equipment,
                kind=kind,
            )
            if row.id in rows:
                raise BankError(f"Two exercises would get the id {row.id}")
        over = review.muscles.get(gname)
        if over:
            if not over.get("primary"):
                raise BankError(f"{gname}: muscle override needs 'primary'")
            row = row.model_copy(
                update={
                    "primary_muscle": over.get("primary"),
                    "other_muscles": list(over.get("other") or []),
                }
            )
        if gname in review.kinds:
            row = row.model_copy(update={"kind": review.kinds[gname]})
        rows[row.id] = row
    # A name always wins over a search alias: drop aliases that are another exercise's name.
    names = {norm_name(r.name): r.id for r in rows.values()}
    for rid, r in rows.items():
        kept = [a for a in r.aliases if names.get(norm_name(a), rid) == rid]
        if kept != r.aliases:
            rows[rid] = r.model_copy(update={"aliases": kept})
    return sorted(rows.values(), key=lambda r: r.name.lower())


NEAR = 0.9


def near_pairs(rows: list[BankExercise]) -> list[tuple[str, str]]:
    """Name pairs that look alike (ratio >= NEAR), not two equipment versions of one movement."""
    keyed = [(norm_name(r.name), r.name) for r in rows]
    out = []
    for i, (a, an) in enumerate(keyed):
        for b, bn in keyed[i + 1 :]:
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
            raise BankError(
                f"'{seen[k]}' and '{r.name}' are the same name: merge them or rename one"
            )
        seen[k] = r.name
    ok = {frozenset(p) for p in distinct}
    bad = [p for p in near_pairs(rows) if frozenset(p) not in ok]
    if bad:
        raise BankError(
            "near-duplicate names (merge, rename, or add to `distinct`): "
            + "; ".join(f"{a} / {b}" for a, b in bad)
        )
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
