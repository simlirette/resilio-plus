"""HX2 — athlete-provided HYROX race result storage."""

from datetime import date

import pytest
from pydantic import ValidationError

from resilio.core.hyrox.store import HyroxStore, HyroxStoreError
from resilio.schemas.hyrox import HyroxRaceResult

STATIONS = {
    "ski_erg": 270, "sled_push": 200, "sled_pull": 260, "burpee_broad_jump": 240,
    "row_erg": 280, "farmers_carry": 110, "sandbag_lunges": 250, "wall_balls": 400,
}
RUNS = [270, 285, 290, 288, 292, 286, 295, 310]


def _payload(**kw) -> dict:
    total = sum(RUNS) + sum(STATIONS.values()) + 330
    base = {"date": "2030-03-02", "venue": "Test Venue", "division": "men_open", "total_s": total,
            "runs_s": RUNS, "stations_s": STATIONS, "roxzone_s": 330}
    base.update(kw)
    return base


def test_add_list_show(tmp_path):
    store = HyroxStore(tmp_path)
    path, warnings = store.add(HyroxRaceResult(**_payload()))
    assert path.name == "2030-03-02_test-venue.yaml"
    assert warnings == []
    assert [r.venue for r in store.list()] == ["Test Venue"]
    assert store.get(date(2030, 3, 2)).total_s == _payload()["total_s"]
    assert store.get(date(2030, 3, 3)) is None


def test_seven_runs_rejected():
    with pytest.raises(ValidationError, match="8 positive run times"):
        HyroxRaceResult(**_payload(runs_s=RUNS[:7]))


def test_missing_station_rejected():
    stations = dict(STATIONS)
    stations.pop("wall_balls")
    with pytest.raises(ValidationError, match="wall_balls"):
        HyroxRaceResult(**_payload(stations_s=stations))


def test_non_singles_rejected():
    with pytest.raises(ValidationError, match="Singles"):
        HyroxRaceResult(**_payload(format="doubles"))


def test_sum_mismatch_is_a_warning(tmp_path):
    _, warnings = HyroxStore(tmp_path).add(HyroxRaceResult(**_payload(total_s=_payload()["total_s"] + 30)))
    assert any("differ" in w for w in warnings)


def test_small_rounding_gap_is_fine(tmp_path):
    _, warnings = HyroxStore(tmp_path).add(HyroxRaceResult(**_payload(total_s=_payload()["total_s"] + 8)))
    assert warnings == []


def test_unknown_division_rejected(tmp_path):
    with pytest.raises(HyroxStoreError, match="unknown division"):
        HyroxStore(tmp_path).add(HyroxRaceResult(**_payload(division="mixed_doubles")))


def test_duplicate_needs_replace_and_archives(tmp_path):
    store = HyroxStore(tmp_path)
    store.add(HyroxRaceResult(**_payload()))
    with pytest.raises(HyroxStoreError, match="already stored"):
        store.add(HyroxRaceResult(**_payload(notes="second")))
    path, _ = store.add(HyroxRaceResult(**_payload(notes="second")), replace=True, today=date(2030, 3, 5))
    assert store.get(date(2030, 3, 2)).notes == "second"
    archived = tmp_path / "results" / "archive" / "2030-03-02_test-venue_2030-03-05.yaml"
    assert archived.exists()  # never deleted
    assert path.exists()
