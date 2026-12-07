import pytest

from resilio.core.wellness_resolve import BOUNDS, DEFAULT_PRIORITY, FIELDS, load_priority, resolve


def rec(**values):
    return {"g": {"fetched_at": "t", "values": values}}


def test_polar_wins_and_src_is_recorded():
    raw = {"polar": {"2030-01-02": rec(hrv=60.0)}, "intervals": {"2030-01-02": rec(hrv=55.0, restingHR=50)}}
    day = resolve(raw)["2030-01-02"]
    assert day["hrv"] == 60.0 and day["restingHR"] == 50
    assert day["_src"] == {"hrv": "polar", "restingHR": "intervals"}


def test_fallback_when_first_source_missing():
    raw = {"polar": {}, "intervals": {"2030-01-02": rec(hrv=55.0)}}
    assert resolve(raw)["2030-01-02"]["_src"]["hrv"] == "intervals"


def test_out_of_bounds_is_rejected_and_falls_back():
    raw = {"polar": {}, "intervals": {"2030-01-02": rec(restingHR=123, hrv=50.0)}}
    day = resolve(raw)["2030-01-02"]
    assert "restingHR" not in day
    assert day["_rejected"]["restingHR"] == [{"value": 123, "source": "intervals", "reason": "outside 30-100"}]


def test_bad_polar_value_falls_back_to_intervals():
    raw = {"polar": {"2030-01-02": rec(hrv=400.0)}, "intervals": {"2030-01-02": rec(hrv=55.0)}}
    day = resolve(raw)["2030-01-02"]
    assert day["hrv"] == 55.0 and day["_rejected"]["hrv"][0]["source"] == "polar"


def test_missing_stays_absent_and_empty_day_dropped():
    raw = {"polar": {"2030-01-02": rec(hrv=None)}, "intervals": {"2030-01-03": {}}}
    assert resolve(raw) == {}


def test_zero_steps_is_not_worn():
    raw = {"polar": {"2030-01-02": rec(steps=0)}, "intervals": {"2030-01-02": rec(steps=8000)}}
    assert resolve(raw)["2030-01-02"]["steps"] == 8000


def test_non_numeric_is_rejected():
    raw = {"polar": {"2030-01-02": rec(hrv="n/a")}, "intervals": {}}
    assert resolve(raw)["2030-01-02"]["_rejected"]["hrv"][0]["reason"] == "not a number"


def test_vo2max_and_resting_hr_only_from_intervals():
    raw = {"polar": {"2030-01-02": rec(vo2max=50.0, restingHR=45)}, "intervals": {}}
    assert resolve(raw) == {}


def test_catalogue_covers_every_priority_field():
    assert set(DEFAULT_PRIORITY) <= set(FIELDS)
    assert set(BOUNDS) <= set(FIELDS)
    assert all(origin in ("measured", "provider_derived") for _, origin, _ in FIELDS.values())


def test_load_priority_overrides_and_validates():
    merged = load_priority({"wellness": {"source_priority": {"steps": ["intervals"]}}})
    assert merged["steps"] == ["intervals"] and merged["hrv"] == ["polar", "intervals"]
    assert load_priority({}) == DEFAULT_PRIORITY
    with pytest.raises(ValueError):
        load_priority({"wellness": {"source_priority": {"hrv": ["garmin"]}}})


def test_priority_must_be_mapping():
    with pytest.raises(ValueError):
        load_priority({"wellness": {"source_priority": ["polar"]}})


def test_priority_empty_list_rejected():
    with pytest.raises(ValueError):
        load_priority({"wellness": {"source_priority": {"hrv": []}}})


def test_nan_is_rejected():
    raw = {"polar": {}, "intervals": {"2030-01-02": rec(hrv=float("nan"))}}
    day = resolve(raw)["2030-01-02"]
    assert "hrv" not in day and day["_rejected"]["hrv"][0]["reason"] == "not a number"


def test_documented_ranges_enforced():
    raw = {"polar": {"2030-01-02": rec(ansCharge=15)}, "intervals": {}}
    assert resolve(raw)["2030-01-02"]["_rejected"]["ansCharge"][0]["reason"].startswith("outside")
