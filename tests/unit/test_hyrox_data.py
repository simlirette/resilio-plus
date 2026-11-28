"""HX1 — HYROX domain data files and loaders (spec 2026-11-28, REF = research/by-claude/hyrox/01)."""

import json

import pytest

from resilio.core.hyrox import data

# REF §3.1 (Singles rulebook 26/27): division -> station -> race load (kg)
RULEBOOK_LOADS = {
    "women_open": {"sled_push": 102, "sled_pull": 78, "farmers_carry": 16, "sandbag_lunges": 10, "wall_balls": 4},
    "women_pro": {"sled_push": 152, "sled_pull": 103, "farmers_carry": 24, "sandbag_lunges": 20, "wall_balls": 6},
    "men_open": {"sled_push": 152, "sled_pull": 103, "farmers_carry": 24, "sandbag_lunges": 20, "wall_balls": 6},
    "men_pro": {"sled_push": 202, "sled_pull": 153, "farmers_carry": 32, "sandbag_lunges": 30, "wall_balls": 9},
}
WALL_BALL_TARGET = {"women_open": 2.70, "women_pro": 2.70, "men_open": 3.00, "men_pro": 3.00}


@pytest.mark.parametrize("division", sorted(RULEBOOK_LOADS))
@pytest.mark.parametrize("station", ["sled_push", "sled_pull", "farmers_carry", "sandbag_lunges", "wall_balls"])
def test_race_loads_match_rulebook(division, station):
    assert data.race_load(division, station) == RULEBOOK_LOADS[division][station]


@pytest.mark.parametrize("division", sorted(WALL_BALL_TARGET))
def test_wall_ball_target(division):
    assert data.wall_ball_target_m(division) == WALL_BALL_TARGET[division]


@pytest.mark.parametrize("station", ["ski_erg", "row_erg", "burpee_broad_jump"])
def test_unloaded_stations_have_no_race_load(station):
    assert data.race_load("men_open", station) is None


def test_unknown_division_raises():
    with pytest.raises(data.HyroxDataError, match="unknown division"):
        data.race_load("mixed_doubles", "sled_push")


def test_station_order_and_distances():
    st = data.stations()
    assert [s["key"] for s in st] == [
        "ski_erg", "sled_push", "sled_pull", "burpee_broad_jump",
        "row_erg", "farmers_carry", "sandbag_lunges", "wall_balls",
    ]
    by_key = {s["key"]: s for s in st}
    assert by_key["ski_erg"]["distance_m"] == 1000
    assert by_key["sled_push"]["distance_m"] == 50
    assert by_key["burpee_broad_jump"]["distance_m"] == 80
    assert by_key["farmers_carry"]["distance_m"] == 200
    assert by_key["sandbag_lunges"]["distance_m"] == 100
    assert by_key["wall_balls"]["reps"] == 100


def test_presets_and_penalties():
    assert data.erg_damper_preset() == 6
    pen = {p["code"]: p for p in data.load_divisions()["penalties"]}
    assert pen["sandbag_off_shoulders"]["seconds"] == 15
    assert pen["implement_returned_incorrectly"]["seconds"] == 30
    assert pen["incomplete_station"]["result"] == "disqualification"


def test_data_files_carry_provenance():
    for name in ("divisions.json", "run_pace_by_finish.json", "elite_reference.json", "station_substitutes.json"):
        doc = data.load_json(name)
        for field in ("source", "tier", "caveat", "review_by"):
            assert doc.get(field), f"{name} missing {field}"
    assert data.load_divisions()["season"] == "2026/27"


@pytest.mark.parametrize(
    ("division", "seconds", "expected"),
    [
        ("men_open", 55 * 60, 217),          # 55:00 -> 3:37
        ("men_open", 59 * 60 + 59, 217),     # 59:59 -> same bracket
        ("men_open", 60 * 60, 232),          # 1:00:00 -> 3:52
        ("men_open", 75 * 60 + 30, 279),     # 1:15:30 -> 4:39
        ("women_open", 75 * 60, 287),        # 4:47
        ("men_pro", 75 * 60, 266),           # 4:26
        ("women_pro", 75 * 60, 274),         # 4:34
        ("men_open", 109 * 60 + 59, 375),    # 1:49:59 -> 6:15
        ("women_pro", 105 * 60, 365),        # 6:05
        ("men_open", 54 * 60 + 59, None),    # below the table
        ("men_open", 110 * 60, None),        # above the table
        ("women_open", 57 * 60, None),       # "—" in REF
    ],
)
def test_bracket_pace(division, seconds, expected):
    assert data.bracket_pace(division, seconds) == expected


def test_bracket_table_is_contiguous():
    br = data.load_json("run_pace_by_finish.json")["brackets"]
    assert len(br) == 11
    for prev, nxt in zip(br, br[1:]):
        assert nxt["min_s"] == prev["max_s"] + 1


def test_elite_reference():
    assert data.elite_time("men", "running") == 27 * 60 + 38
    assert data.elite_time("women", "wall_balls") == 3 * 60 + 59
    assert data.elite_time("men", "roxzone") == 4 * 60 + 10
    assert data.elite_comparable("sled_push") is False
    assert data.elite_comparable("ski_erg") is True


def test_substitutes_table():
    assert [s["key"] for s in data.substitutes_for("sled_push")] == [
        "nm_treadmill_push", "heavy_prowler", "backward_drag"]
    assert [s["key"] for s in data.substitutes_for("ski_erg")] == ["row_erg_rpe", "bike_rpe"]
    assert [s["key"] for s in data.substitutes_for("row_erg")] == ["ski_erg_rpe", "bike_rpe"]
    assert [s["key"] for s in data.substitutes_for("wall_balls")] == ["wall_ball_marked_height", "thruster"]
    assert [s["key"] for s in data.substitutes_for("sandbag_lunges")] == [
        "db_front_rack_lunge", "kb_front_rack_lunge"]
    assert [s["key"] for s in data.substitutes_for("farmers_carry")] == ["db_farmers"]
    assert data.substitutes_for("sled_pull") == []  # D5: no table entry yet
    for station in ("sled_push", "ski_erg", "row_erg", "wall_balls", "sandbag_lunges", "farmers_carry"):
        for sub in data.substitutes_for(station):
            assert sub["load_rule"] in {"race_load_total", "race_load_each", "rpe_matched", "none"}
            assert sub["source"] and sub["tier"] and sub["text"]


def test_station_requirements():
    assert data.station_requires("sled_push") == ["sled_and_turf"]
    assert data.station_requires("ski_erg") == ["ski_erg"]
    assert data.station_requires("burpee_broad_jump") == []


def test_malformed_file_names_the_file(tmp_path, monkeypatch):
    bad = tmp_path / "divisions.json"
    bad.write_text("{not json", encoding="utf-8")
    monkeypatch.setattr(data, "DATA_DIR", tmp_path)
    data.load_json.cache_clear()
    try:
        with pytest.raises(data.HyroxDataError, match="divisions.json"):
            data.load_json("divisions.json")
    finally:
        data.load_json.cache_clear()


def test_data_files_are_valid_json_on_disk():
    for path in data.DATA_DIR.glob("*.json"):
        json.loads(path.read_text(encoding="utf-8"))


def test_hyrox_rules_h1_to_h25():
    from pathlib import Path

    path = Path(__file__).parent.parent.parent / "docs" / "knowledge" / "hyrox_coach_rules.json"
    doc = json.loads(path.read_text(encoding="utf-8"))
    assert doc["target_agent"] == "Head Coach"  # D6
    names = [r["rule_name"] for r in doc["extracted_rules"]]
    assert [n.split(" ")[0] for n in names] == [f"H{i}" for i in range(1, 26)]
    for rule in doc["extracted_rules"]:
        assert "hyrox" in rule["applies_to"]
        assert "(tier " in rule["source"] or "(rulebook)" in rule["source"]
