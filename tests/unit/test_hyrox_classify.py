"""HX1 — HYROX activity classification from names (spec D7)."""

import pytest

from resilio.core.hyrox.classify import classify_hyrox
from resilio.core.normalization import normalize_activity, normalize_sport_type
from resilio.schemas.activity import RawActivity, SportType


@pytest.mark.parametrize(
    ("strava_type", "name", "expected"),
    [
        ("HIIT", "HYROX half sim", SportType.HYROX_SIM),
        ("HighIntensityIntervalTraining", "Brick: run + ski", SportType.HYROX_SIM),
        ("Workout", "Full simulation", SportType.HYROX_SIM),
        ("Workout", "Sled pushes", SportType.HYROX_SLED),
        ("WeightTraining", "Prowler + sled pull", SportType.HYROX_SLED),
        ("Crossfit", "Lunges + wall balls", SportType.HYROX_LUNGE_WB),
        ("Crossfit", "Wall-ball EMOM", SportType.HYROX_LUNGE_WB),
        ("WeightTraining", "SkiErg 4x1k", SportType.SKI_ERG),
        ("Workout", "ski erg intervals", SportType.SKI_ERG),
        ("Rowing", "Concept2 intervals", SportType.ROW_ERG),
        ("VirtualRow", "RowErg 5k", SportType.ROW_ERG),
        ("HIIT", "sled + ski erg", SportType.HYROX_STATION),
        ("HIIT", "HYROX class", SportType.HYROX_STATION),
        ("Workout", "Roxzone drills", SportType.HYROX_STATION),
    ],
)
def test_keywords(strava_type, name, expected):
    assert classify_hyrox(strava_type, name) == expected


@pytest.mark.parametrize(
    ("strava_type", "name"),
    [
        ("Run", "HYROX sim"),            # runs always stay runs
        ("TrailRun", "sled drag hill"),
        ("HIIT", "Tabata"),              # no keyword
        ("Workout", "Gym"),
        ("HIIT", "Flight simulator"),    # "sim" is word-bounded
        ("Ride", "HYROX commute"),       # not a candidate Strava type
        ("Rowing", "Lake row"),          # rowing without an erg keyword
    ],
)
def test_no_classification(strava_type, name):
    assert classify_hyrox(strava_type, name) is None


def test_sub_type_counts_as_candidate():
    assert classify_hyrox("Unknown", "HYROX sim", sub_type="HIIT") == SportType.HYROX_SIM


@pytest.mark.parametrize(
    ("strava_type", "name", "expected"),
    [
        ("Workout", "Gym", SportType.STRENGTH),       # unchanged alias path
        ("HIIT", "Tabata", SportType.CROSSFIT),
        ("Run", "HYROX sim", SportType.RUN),
        ("Rowing", "Lake row", SportType.OTHER),
        ("Workout", "Sled pushes", SportType.HYROX_SLED),
    ],
)
def test_normalize_sport_type_with_name(strava_type, name, expected):
    assert normalize_sport_type(strava_type, None, name=name) == expected


def test_normalize_sport_type_without_name_unchanged():
    assert normalize_sport_type("Workout") == SportType.STRENGTH
    assert normalize_sport_type("HIIT") == SportType.CROSSFIT


def test_normalize_activity_uses_name():
    raw = RawActivity(id="a1", source="strava", sport_type="HIIT", name="HYROX half sim",
                      date="2030-01-08", duration_seconds=3600)
    assert normalize_activity(raw).sport_type == SportType.HYROX_SIM


@pytest.mark.parametrize("sport", ["hyrox_sim", "hyrox_station", "hyrox_sled", "hyrox_lunge_wb"])
def test_duration_fallback_rpe_for_hyrox_family(sport):
    from resilio.core.notes import estimate_rpe_from_duration

    # Same as crossfit, today's mapping for these sessions (spec HX1).
    assert estimate_rpe_from_duration(sport, 60).value == 7


@pytest.mark.parametrize("sport", ["ski_erg", "row_erg"])
def test_duration_fallback_rpe_for_ergs_uses_default(sport):
    from resilio.core.notes import estimate_rpe_from_duration

    assert estimate_rpe_from_duration(sport, 60).value == 5
