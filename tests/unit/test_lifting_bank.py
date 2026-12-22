import json

import pytest

from resilio.core.lifting import bank
from resilio.schemas.lifting import ExerciseTemplate


def test_norm_name_merges_case_plurals_hyphens_and_deadlift_spelling():
    assert bank.norm_name("Goblet Squats") == bank.norm_name("goblet squat")
    assert bank.norm_name("Romanian Dead Lifts") == bank.norm_name("Romanian Deadlift")
    assert bank.norm_name("Push-Ups") == bank.norm_name("Push Up")
    assert bank.norm_name("Overhead Press (Dumbbell)") != bank.norm_name("Overhead Press")
    assert bank.norm_name("Cross Press") == "cross press"  # 'ss' endings are not plurals


def test_split_title_returns_base_and_bracket():
    assert bank.split_title("Bench Press (Barbell)") == ("Bench Press", "Barbell")
    assert bank.split_title("Burpee") == ("Burpee", None)


def test_convert_muscles_maps_endur_names_to_hevy_vocabulary():
    primary, others, kind = bank.convert_muscles(
        ["Quadriceps", "Glutes", "Hip Flexors", "Abs", "Obliques"]
    )
    assert (primary, others, kind) == ("quadriceps", ["glutes", "abdominals"], "strength")


def test_convert_muscles_stretching_and_warmup_set_the_kind():
    assert bank.convert_muscles(["StretchingLegBack", "StretchingBack"]) == (None, [], "mobility")
    assert bank.convert_muscles(["WarmUp"]) == (None, [], "warmup")


def test_convert_muscles_unknown_name_fails():
    with pytest.raises(bank.BankError, match="Unknown ENDUR muscle 'Spleen'"):
        bank.convert_muscles(["Spleen"])


def test_bank_exercise_template_counts_only_strength():
    s = bank.BankExercise(
        id="b_x", name="X", primary_muscle="chest", other_muscles=["triceps"], kind="strength"
    )
    m = bank.BankExercise(id="b_y", name="Y", primary_muscle="hamstrings", kind="mobility")
    assert (s.as_template().primary_muscle_group, s.as_template().secondary_muscle_groups) == (
        "chest",
        ["triceps"],
    )
    assert (m.as_template().primary_muscle_group, m.as_template().secondary_muscle_groups) == (
        "other",
        [],
    )


def _endur(tmp_path, exercises, programs=None, workouts=None, equipment=None):
    raw = tmp_path / "raw"
    (raw / "exercises").mkdir(parents=True)
    (raw / "programs").mkdir()
    (raw / "workouts").mkdir()
    (raw / "exercises" / "alex.json").write_text(
        json.dumps({"exercises": exercises}), encoding="utf-8"
    )
    (raw / "equipment.json").write_text(
        json.dumps(
            {
                "equipment": equipment
                or [{"key": "18eq", "label": "Dumbbells"}, {"key": "21eq", "label": "Mat"}]
            }
        ),
        encoding="utf-8",
    )
    for i, p in enumerate(programs or []):
        (raw / "programs" / f"{i}.json").write_text(json.dumps(p), encoding="utf-8")
    for i, w in enumerate(workouts or []):
        (raw / "workouts" / f"{i}.json").write_text(json.dumps(w), encoding="utf-8")
    return raw


def _part(*keys, mode=None):
    return {"exercises": [{"exercise": {"key": k}, "overrideMode": mode} for k in keys]}


def test_read_endur_keeps_used_exercises_with_uses_muscles_equipment(tmp_path):
    raw = _endur(
        tmp_path,
        [
            {
                "key": "a1",
                "title": "Goblet  Squats",
                "mode": "Repetitions",
                "groupsOfMuscles": ["Quadriceps", "Glutes"],
                "equipment": [{"key": "18eq"}],
            },
            {
                "key": "a2",
                "title": "Never Used",
                "mode": "Repetitions",
                "groupsOfMuscles": ["Chest"],
                "equipment": [],
            },
        ],
        programs=[
            {"title": "P", "structure": [{"days": [{"workout": {"parts": [_part("a1", "a1")]}}]}]}
        ],
        workouts=[{"title": "W", "parts": [_part("a1", mode="Seconds")]}],
    )
    got = bank.read_endur(raw)
    assert [e.title for e in got] == ["Goblet Squats"]
    e = got[0]
    assert (e.uses, e.muscles, e.equipment) == (3, ["Quadriceps", "Glutes"], ["Dumbbells"])
    assert e.modes == {"Repetitions": 2, "Seconds": 1}


def test_read_endur_merges_same_title_from_two_catalogs(tmp_path):
    raw = _endur(
        tmp_path,
        [
            {
                "key": "a1",
                "title": "Plank",
                "mode": "Seconds",
                "groupsOfMuscles": ["Abs"],
                "equipment": [],
            },
            {
                "key": "m1",
                "title": "Plank",
                "mode": "Seconds",
                "groupsOfMuscles": ["Abs"],
                "equipment": [],
            },
        ],
        workouts=[{"title": "W", "parts": [_part("a1", "m1")]}],
    )
    got = bank.read_endur(raw)
    assert len(got) == 1 and got[0].uses == 2 and got[0].keys == ["a1", "m1"]


def test_read_endur_missing_folder_fails_clearly(tmp_path):
    with pytest.raises(bank.BankError, match="ENDUR extract not found"):
        bank.read_endur(tmp_path / "nope")


def _hevy(*rows):
    return [
        ExerciseTemplate(id=i, title=t, primary_muscle_group=p, equipment=eq)
        for i, t, p, eq in rows
    ]


def test_draft_links_exact_names_with_matching_equipment_and_sets_kinds():
    hevy = _hevy(
        ("H1", "Goblet Squat", "quadriceps", "dumbbell"),
        ("H2", "Overhead Press (Barbell)", "shoulders", "barbell"),
        ("H3", "Overhead Press (Dumbbell)", "shoulders", "dumbbell"),
        ("H4", "Running", "cardio", "none"),
    )
    endur = [
        bank.EndurExercise(title="Goblet Squats", equipment=["Dumbbells"], muscles=["Quadriceps"]),
        bank.EndurExercise(title="Overhead Press", equipment=["Dumbbells"], muscles=["Shoulder"]),
        bank.EndurExercise(title="Hamstring Stretch", muscles=["Hamstring"]),
        bank.EndurExercise(title="Leg Swings", muscles=["WarmUp"]),
        bank.EndurExercise(title="Easy Run", muscles=["Quadriceps"]),
    ]
    d = bank.draft_review(hevy, endur)
    assert d.links == {"Goblet Squats": "H1", "Overhead Press": "H3"}
    # warm-up from the WarmUp label; mobility from the name when ENDUR tags a plain muscle
    assert d.kinds == {"Run": "cardio", "Leg Swings": "warmup", "Hamstring Stretch": "mobility"}
    assert d.families["Run"] == ["Easy Run"]


def test_review_roundtrip_yaml(tmp_path):
    r = bank.BankReview(
        families={"Run": ["Run", "Easy Run"]},
        links={"Run": "H4"},
        names={"Overhead Press": "Overhead Press (Dumbbell)"},
        kinds={"Hamstring Stretch": "mobility"},
        muscles={"Devil Press": {"primary": "shoulders", "other": ["chest"]}},
        distinct=[["DB Standing Lunges", "Front Lunges"]],
    )
    p = tmp_path / "review.yaml"
    bank.save_review(p, r)
    assert bank.load_review(p) == r


def test_review_rejects_unknown_kind(tmp_path):
    p = tmp_path / "review.yaml"
    p.write_text("kinds:\n  X: cooldown\n", encoding="utf-8")
    with pytest.raises(bank.BankError, match="kind 'cooldown'"):
        bank.load_review(p)


def _build(hevy, endur, **review):
    return {r.name: r for r in bank.build_bank(hevy, endur, bank.BankReview(**review))}


def test_linked_endur_name_wins_keeps_hevy_id_and_adds_hevy_title_as_alias():
    hevy = _hevy(("H1", "Goblet Squat", "quadriceps", "dumbbell"))
    rows = _build(
        hevy,
        [
            bank.EndurExercise(
                title="Goblet Squats", equipment=["Dumbbells"], muscles=["Quadriceps"]
            )
        ],
        links={"Goblet Squats": "H1"},
    )
    r = rows["Goblet Squats"]
    assert (r.id, r.aliases, r.primary_muscle, r.equipment) == (
        "H1",
        ["Goblet Squat"],
        "quadriceps",
        ["Dumbbells"],
    )
    assert "Goblet Squat" not in rows


def test_equipment_bracket_of_the_hevy_title_is_added_to_the_endur_name():
    hevy = _hevy(("H3", "Overhead Press (Dumbbell)", "shoulders", "dumbbell"))
    rows = _build(
        hevy,
        [bank.EndurExercise(title="Overhead Press", equipment=["Dumbbells"], muscles=["Shoulder"])],
        links={"Overhead Press": "H3"},
    )
    assert rows["Overhead Press (Dumbbell)"].id == "H3"


def test_family_becomes_one_exercise_with_members_as_aliases():
    hevy = _hevy(("H4", "Running", "cardio", "none"))
    endur = [
        bank.EndurExercise(title=t, muscles=["Quadriceps"])
        for t in ("Run", "Easy Run", "Tempo Run")
    ]
    rows = _build(
        hevy, endur, families={"Run": ["Run", "Easy Run", "Tempo Run"]}, links={"Run": "H4"}
    )
    r = rows["Run"]
    assert (r.id, r.kind) == ("H4", "cardio")
    assert r.aliases == ["Running", "Easy Run", "Tempo Run"]


def test_endur_only_exercise_gets_own_id_and_converted_muscles():
    rows = _build(
        [],
        [
            bank.EndurExercise(
                title="Devil Press",
                equipment=["Dumbbells"],
                muscles=["Chest", "Triceps", "Back", "Shoulder"],
            )
        ],
    )
    r = rows["Devil Press"]
    assert (r.id, r.primary_muscle, r.other_muscles, r.kind) == (
        "b_devil-press",
        "chest",
        ["triceps", "upper_back", "shoulders"],
        "strength",
    )


def test_review_overrides_name_muscles_and_kind():
    rows = _build(
        [],
        [
            bank.EndurExercise(
                title="Thrusters", equipment=["Dumbbells"], muscles=["Quadriceps", "Glutes"]
            ),
            bank.EndurExercise(title="Butt Kicks", muscles=["Hamstring", "Calves"]),
        ],
        names={"Thrusters": "Thrusters (Dumbbell)"},
        muscles={"Thrusters": {"primary": "quadriceps", "other": ["glutes", "shoulders"]}},
        kinds={"Butt Kicks": "warmup"},
    )
    assert rows["Thrusters (Dumbbell)"].other_muscles == ["glutes", "shoulders"]
    assert rows["Thrusters (Dumbbell)"].id == "b_thrusters-dumbbell"
    assert rows["Butt Kicks"].kind == "warmup"


def test_stretch_is_mobility_without_counted_muscles():
    r = _build([], [bank.EndurExercise(title="Forward Bend", muscles=["StretchingLegBack"])])[
        "Forward Bend"
    ]
    assert (r.kind, r.primary_muscle) == ("mobility", None)


def test_hevy_rows_without_endur_keep_their_title_and_muscles():
    hevy = [
        ExerciseTemplate(
            id="H9",
            title="Hip Thrust (Barbell)",
            primary_muscle_group="glutes",
            secondary_muscle_groups=["hamstrings"],
            equipment="barbell",
        )
    ]
    r = _build(hevy, [])["Hip Thrust (Barbell)"]
    assert (r.id, r.other_muscles, r.equipment, r.kind) == (
        "H9",
        ["hamstrings"],
        ["Barbell"],
        "strength",
    )


def test_two_endur_exercises_linked_to_one_hevy_id_fail():
    hevy = _hevy(("H5", "Lunge (Dumbbell)", "quadriceps", "dumbbell"))
    endur = [
        bank.EndurExercise(title="Front Lunges", muscles=["Quadriceps"]),
        bank.EndurExercise(title="DB Standing Lunges", muscles=["Quadriceps"]),
    ]
    with pytest.raises(bank.BankError, match="both linked to H5"):
        bank.build_bank(
            hevy, endur, bank.BankReview(links={"Front Lunges": "H5", "DB Standing Lunges": "H5"})
        )


def test_link_to_unknown_hevy_id_fails():
    with pytest.raises(bank.BankError, match="unknown Hevy id 'NOPE'"):
        bank.build_bank(
            [],
            [bank.EndurExercise(title="X", muscles=["Chest"])],
            bank.BankReview(links={"X": "NOPE"}),
        )


def _row(i, name, *aliases):
    return bank.BankExercise(id=i, name=name, aliases=list(aliases))


def test_same_normalised_name_fails():
    with pytest.raises(bank.BankError, match="'Goblet Squat' and 'Goblet Squats'"):
        bank.check_names([_row("a", "Goblet Squat"), _row("b", "Goblet Squats")], [])


def test_near_names_fail_unless_reviewed_as_distinct():
    assert (
        bank.near_pairs([_row("a", "Front Lunges"), _row("b", "Front Lunge Jumps")]) == []
    )  # ratio 0.74: not near
    with pytest.raises(bank.BankError, match="near-duplicate"):  # ratio 0.92
        bank.check_names([_row("a", "Lying Twist"), _row("b", "Lying Twister")], [])
    bank.check_names(
        [_row("a", "Lying Twist"), _row("b", "Lying Twister")], [["Lying Twister", "Lying Twist"]]
    )


def test_equipment_variants_are_allowed():
    bank.check_names(
        [
            _row("a", "Bench Press (Barbell)"),
            _row("b", "Bench Press (Dumbbell)"),
            _row("c", "Bench Press"),
        ],
        [],
    )


def test_alias_pointing_to_two_exercises_fails():
    with pytest.raises(bank.BankError, match="alias 'Running'"):
        bank.check_names([_row("a", "Run", "Running"), _row("b", "Jog", "Running")], [])


def test_name_index_finds_names_and_aliases():
    idx = bank.name_index([_row("H4", "Run", "Running", "Easy Run"), _row("b_x", "Devil Press")])
    assert idx[bank.norm_name("easy runs")] == "H4" and idx[bank.norm_name("Devil Press")] == "b_x"


# --- review fixes: families are cardio, bad review values fail clearly ---


def test_draft_marks_families_as_cardio():
    endur = [bank.EndurExercise(title="Easy Run", muscles=["Quadriceps", "Calves"])]
    assert bank.draft_review([], endur).kinds == {"Run": "cardio"}


def test_unlinked_family_is_cardio_even_without_a_kind_in_the_review():
    endur = [bank.EndurExercise(title=t, muscles=["Quadriceps"]) for t in ("Run", "Easy Run")]
    rows = bank.build_bank([], endur, bank.BankReview(families={"Run": ["Run", "Easy Run"]}))
    assert [(r.name, r.kind) for r in rows] == [("Run", "cardio")]


def test_muscle_override_without_primary_fails():
    endur = [bank.EndurExercise(title="Devil Press", muscles=["Chest"])]
    review = bank.BankReview(muscles={"Devil Press": {"other": ["chest"]}})
    with pytest.raises(bank.BankError, match="Devil Press: muscle override needs 'primary'"):
        bank.build_bank([], endur, review)


def test_unknown_kind_fails_in_build_too():
    endur = [bank.EndurExercise(title="X", muscles=["Chest"])]
    with pytest.raises(bank.BankError, match="kind 'cooldown'"):
        bank.build_bank([], endur, bank.BankReview(kinds={"X": "cooldown"}))


def test_name_without_letters_or_digits_fails():
    with pytest.raises(bank.BankError, match="no letters or digits"):
        bank.build_bank([], [bank.EndurExercise(title="---", muscles=["Chest"])], bank.BankReview())


def test_missing_equipment_file_is_a_bank_error(tmp_path):
    raw = _endur(tmp_path, [])
    (raw / "equipment.json").unlink()
    with pytest.raises(bank.BankError, match="equipment.json"):
        bank.read_endur(raw)


from resilio.core.lifting.store import LiftingStore  # noqa: E402


def test_store_templates_are_hevy_plus_bank_with_bank_winning(tmp_path):
    s = LiftingStore(tmp_path)
    s.save_templates(
        [ExerciseTemplate(id="H1", title="Goblet Squat", primary_muscle_group="quadriceps")]
    )
    assert set(s.load_templates()) == {"H1"}  # no bank file: unchanged
    s.save_bank(
        [
            bank.BankExercise(id="H1", name="Goblet Squats", primary_muscle="quadriceps"),
            bank.BankExercise(id="b_devil-press", name="Devil Press", primary_muscle="chest"),
        ]
    )
    t = s.load_templates()
    assert t["H1"].title == "Goblet Squats" and t["b_devil-press"].primary_muscle_group == "chest"
    assert set(s.load_hevy_templates()) == {"H1"}
    assert s.load_hevy_templates()["H1"].title == "Goblet Squat"
    assert [r.name for r in s.load_bank()] == ["Goblet Squats", "Devil Press"]


@pytest.mark.parametrize("text", ["{not json", "", "{}", '[{"id": "x"}]'])
def test_corrupt_bank_file_does_not_crash_lenient_load(tmp_path, text, caplog):
    s = LiftingStore(tmp_path)
    s.base.mkdir(parents=True, exist_ok=True)
    (s.base / "exercise_bank.json").write_text(text, encoding="utf-8")
    assert s.load_bank() == []
    assert s.load_templates() == {}
    assert "exercise_bank.json" in caplog.text
    with pytest.raises(bank.BankError, match=r"(?s)unreadable.*resilio app bank build"):
        s.load_bank(strict=True)


def test_save_bank_is_atomic_and_leaves_no_temp_file(tmp_path):
    s = LiftingStore(tmp_path)
    s.save_bank([bank.BankExercise(id="b_x", name="X", primary_muscle="chest")])
    assert [p.name for p in tmp_path.iterdir()] == ["exercise_bank.json"]
    assert [r.id for r in s.load_bank(strict=True)] == ["b_x"]


def test_renamed_hevy_exercise_keeps_hevy_classification(tmp_path):
    from resilio.core.lifting.catalog import catalog_entry

    s = LiftingStore(tmp_path)
    s.save_templates(
        [
            ExerciseTemplate(
                id="H1",
                title="Bench Press (Barbell)",
                equipment="barbell",
                primary_muscle_group="chest",
            )
        ]
    )
    before = catalog_entry(s.load_templates()["H1"])
    s.save_bank(
        [bank.BankExercise(id="H1", name="Bench Press Heavy", primary_muscle="chest",
                           equipment=["Dumbbells"])]
    )
    t = s.load_templates()["H1"]
    after = catalog_entry(t)
    assert after.title == "Bench Press Heavy" and t.source_title == "Bench Press (Barbell)"
    assert (t.equipment, t.type, t.is_custom) == ("barbell", "weight_reps", False)
    assert (after.pattern, after.sfr_tier) == (before.pattern, before.sfr_tier)



@pytest.mark.parametrize(
    "labels,expected",
    [
        (["Dumbbells"], "dumbbell"),
        (["Barbell"], "barbell"),
        (["Kettlebell"], "kettlebell"),
        (["Weight Plate"], "plate"),
        (["Resistance Band"], "resistance_band"),
        (["Loop Band"], "resistance_band"),
        (["TRX"], "suspension"),
        (["Leg Press Machine"], "machine"),
        (["Cable"], "machine"),
        (["Sled"], "other"),
        ([], "none"),
    ],
)
def test_bank_only_equipment_uses_hevy_vocabulary(labels, expected):
    row = bank.BankExercise(id="b_x", name="X", primary_muscle="chest", equipment=labels)
    assert row.as_template().equipment == expected


def test_bank_draft_then_build_writes_the_bank(tmp_path, monkeypatch):
    from resilio.api import app as app_api

    s = LiftingStore(tmp_path / "lifting")
    s.save_templates([ExerciseTemplate(id="H1", title="Goblet Squat",
                                       primary_muscle_group="quadriceps", equipment="dumbbell")])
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
    from resilio.api import app as app_api

    s = LiftingStore(tmp_path / "lifting")
    s.save_templates([ExerciseTemplate(id="H1", title="Goblet Squat",
                                       primary_muscle_group="quadriceps")])
    raw = _endur(tmp_path, [{"key": "a1", "title": "Goblet Squats", "mode": "Repetitions",
                             "groupsOfMuscles": ["Quadriceps"], "equipment": []}],
                 workouts=[{"title": "W", "parts": [_part("a1")]}])
    monkeypatch.setattr(app_api, "_store", lambda: s)
    bank.save_review(tmp_path / "lifting" / "exercise_bank_review.yaml", bank.BankReview())
    r = app_api.bank_build(endur=str(raw))  # no link -> duplicate name
    assert app_api.is_app_error(r) and r.error_type == "validation" and "Goblet Squat" in r.message


def test_bank_push_needs_a_built_bank_and_reports_an_unreadable_one(tmp_path, monkeypatch):
    from resilio.api import app as app_api

    s = LiftingStore(tmp_path / "lifting")
    monkeypatch.setattr(app_api, "_store", lambda: s)
    r = app_api.bank_push()
    assert app_api.is_app_error(r) and r.error_type == "not_found"
    (tmp_path / "lifting").mkdir(exist_ok=True)
    (tmp_path / "lifting" / "exercise_bank.json").write_text("{not json", encoding="utf-8")
    r = app_api.bank_push()
    assert app_api.is_app_error(r) and r.error_type == "validation"


def test_read_endur_treats_curly_and_straight_apostrophes_as_one_title(tmp_path):
    raw = _endur(tmp_path, [
        {"key": "a1", "title": "Farmer's Carry", "mode": "Distance", "groupsOfMuscles": ["Forearm"], "equipment": []},
        {"key": "m1", "title": "Farmer\u2019s Carry", "mode": "Distance", "groupsOfMuscles": ["Forearm"], "equipment": []},
    ], workouts=[{"title": "W", "parts": [_part("a1", "m1")]}])
    got = bank.read_endur(raw)
    assert [e.title for e in got] == ["Farmer's Carry"] and got[0].uses == 2


def test_an_alias_equal_to_another_exercise_name_is_dropped():
    hevy = [ExerciseTemplate(id="H1", title="Overhead Squat", primary_muscle_group="quadriceps", equipment="barbell")]
    endur = [bank.EndurExercise(title="Overhead Squats", equipment=["Dumbbells"], muscles=["Quadriceps"])]
    rows = {r.name: r for r in bank.build_bank(
        hevy, endur, bank.BankReview(names={"Overhead Squats": "Overhead Squats (Dumbbell)"}))}
    assert rows["Overhead Squats (Dumbbell)"].aliases == []
    bank.check_names(list(rows.values()), [])  # no alias clash left
