"""HYROX schemas (spec docs/superpowers-optimized/specs/2026-11-28-hyrox-design.md).

HYROX is an add-on to the running + lifting pipeline. ``AthleteProfile.hyrox`` is optional; without it
nothing HYROX-specific runs. Full race equipment is assumed (D5, 2026-11-28), so no equipment is modelled.
"""

from __future__ import annotations

import uuid
from datetime import date as Date
from enum import Enum
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class HyroxLevel(str, Enum):
    OPEN = "open"
    PRO = "pro"


class HyroxSex(str, Enum):
    WOMEN = "women"
    MEN = "men"


class HyroxFormat(str, Enum):
    SINGLES = "singles"
    DOUBLES = "doubles"  # stored only; v1 plans and analyses Singles (D4)
    RELAY = "relay"


class DoublesCategory(str, Enum):
    WOMEN = "women"
    MEN = "men"
    MIXED = "mixed"


class HyroxArchetype(str, Enum):
    RUNNER = "runner"
    STRENGTH = "strength"
    GENERALIST = "generalist"
    BEGINNER = "beginner"


class HyroxStation(str, Enum):
    """The 8 stations in race order (matches resilio/core/hyrox/divisions.json)."""

    SKI_ERG = "ski_erg"
    SLED_PUSH = "sled_push"
    SLED_PULL = "sled_pull"
    BURPEE_BROAD_JUMP = "burpee_broad_jump"
    ROW_ERG = "row_erg"
    FARMERS_CARRY = "farmers_carry"
    SANDBAG_LUNGES = "sandbag_lunges"
    WALL_BALLS = "wall_balls"


class BenchmarkTest(str, Enum):
    """Testing battery, REF §6."""

    RUN_1K_FRESH = "run_1k_fresh"
    SKI_1000M = "ski_1000m"
    ROW_1000M = "row_1000m"
    WALL_BALLS_100 = "wall_balls_100"
    SLED_PUSH_50M = "sled_push_50m"
    SLED_PULL_50M = "sled_pull_50m"
    FARMERS_200M = "farmers_200m"
    LUNGES_100M = "lunges_100m"
    PFT = "pft"


SLED_TESTS = {BenchmarkTest.SLED_PUSH_50M.value, BenchmarkTest.SLED_PULL_50M.value}


class StationBenchmark(BaseModel):
    test: BenchmarkTest
    date: Date
    seconds: int = Field(..., gt=0)
    load_kg: Optional[float] = Field(default=None, gt=0)
    surface: Optional[str] = Field(default=None, description="Sled tests: the surface (rule H20)")
    damper: Optional[int] = Field(default=None, ge=1, le=10)
    breaks: Optional[str] = Field(default=None, description="Wall balls break scheme, e.g. '25-25-25-25'")
    drops: Optional[int] = Field(default=None, ge=0, description="Lunges: sandbag drops (rule H15)")
    notes: Optional[str] = None

    model_config = ConfigDict(use_enum_values=True, extra="forbid")

    @model_validator(mode="after")
    def _sled_needs_surface(self) -> "StationBenchmark":
        if self.test in SLED_TESTS and not (self.surface or "").strip():
            raise ValueError("sled benchmarks need a surface: sled times are only comparable on the same surface (H20)")
        return self


class HyroxProfile(BaseModel):
    level: HyroxLevel
    sex_category: HyroxSex
    format: HyroxFormat = HyroxFormat.SINGLES
    doubles_category: Optional[DoublesCategory] = None
    archetype: Optional[HyroxArchetype] = None
    double_days_possible: bool = False
    benchmarks: list[StationBenchmark] = Field(default_factory=list)
    notes: Optional[str] = None

    model_config = ConfigDict(use_enum_values=True, extra="forbid")

    @property
    def division(self) -> str:
        """divisions.json key, e.g. 'men_open'."""
        return f"{self.sex_category}_{self.level}"


class HyroxRaceResult(BaseModel):
    """An athlete-provided race result (never scraped)."""

    date: Date
    venue: str = Field(..., min_length=1)
    division: str
    format: HyroxFormat = HyroxFormat.SINGLES
    total_s: int = Field(..., gt=0)
    runs_s: list[int] = Field(..., description="Run 1..8 in seconds")
    stations_s: dict[HyroxStation, int]
    roxzone_s: int = Field(..., ge=0)
    source: str = "athlete_provided"
    notes: Optional[str] = None

    model_config = ConfigDict(use_enum_values=True, extra="forbid")

    @field_validator("runs_s")
    @classmethod
    def _eight_runs(cls, v: list[int]) -> list[int]:
        if len(v) != 8 or any(x <= 0 for x in v):
            raise ValueError("runs_s needs 8 positive run times (Run 1..8)")
        return v

    @field_validator("stations_s")
    @classmethod
    def _eight_stations(cls, v: dict) -> dict:
        keys = {getattr(k, "value", k) for k in v}
        missing = [s.value for s in HyroxStation if s.value not in keys]
        if missing or any(x <= 0 for x in v.values()):
            raise ValueError(f"stations_s needs all 8 stations with positive times (missing: {missing})")
        return v

    @model_validator(mode="after")
    def _singles_only(self) -> "HyroxRaceResult":
        if self.format != HyroxFormat.SINGLES.value:
            raise ValueError("only Singles results are supported in v1 (spec D4)")
        return self

    def split_sum_s(self) -> int:
        return sum(self.runs_s) + sum(self.stations_s.values()) + self.roxzone_s


# ============================================================
# HX3 — sessions in week plans and macro blocks
# ============================================================


class HyroxSessionKind(str, Enum):
    BRICK = "brick"
    HALF_SIM = "half_sim"
    FULL_SIM = "full_sim"
    STATION_CAPACITY = "station_capacity"
    SLED_INTERVALS = "sled_intervals"
    ERG_THRESHOLD = "erg_threshold"
    TECHNIQUE = "technique"


class SegmentType(str, Enum):
    RUN = "run"
    STATION = "station"
    REST = "rest"


class PaceSource(str, Enum):
    VDOT_EASY = "vdot_easy"
    VDOT_THRESHOLD = "vdot_threshold"
    VDOT_INTERVAL = "vdot_interval"
    GOAL_BRACKET = "goal_bracket"


class HyroxSegment(BaseModel):
    """One block of a HYROX session, repeated ``rounds`` times by the session."""

    segment_type: SegmentType
    station: Optional[HyroxStation] = None
    distance_m: Optional[int] = Field(default=None, gt=0)
    reps: Optional[int] = Field(default=None, gt=0)
    duration_seconds: Optional[int] = Field(default=None, gt=0)
    load_pct_of_race: Optional[int] = Field(default=None, gt=0, le=200, description="100 = race load")
    load_kg: Optional[float] = Field(default=None, gt=0, description="Filled from divisions.json; never typed")
    pace_source: Optional[PaceSource] = None
    pace_s_per_km: Optional[int] = Field(default=None, gt=0)
    split_s_per_500m: Optional[int] = Field(default=None, gt=0)
    damper: Optional[int] = Field(default=None, ge=1, le=10)
    target_rpe: Optional[int] = Field(default=None, ge=1, le=10)
    rest_after_seconds: Optional[int] = Field(default=None, ge=0)
    notes: Optional[str] = None

    model_config = ConfigDict(use_enum_values=True, extra="forbid")

    @model_validator(mode="after")
    def _station_matches_type(self) -> "HyroxSegment":
        if self.segment_type == SegmentType.STATION.value and self.station is None:
            raise ValueError("station segments need a station")
        if self.segment_type != SegmentType.STATION.value and self.station is not None:
            raise ValueError("only station segments name a station")
        return self


class HyroxPrepItem(BaseModel):
    """One warm-up or cool-down item of a HYROX session (spec V2, design 07), e.g.
    "Air bike + mobility", 600 s, "easy". Shown and timed in the app; no station, no load."""

    title: str = Field(..., min_length=1)
    duration_seconds: Optional[int] = Field(default=None, gt=0)
    distance_m: Optional[int] = Field(default=None, gt=0)
    reps: Optional[int] = Field(default=None, gt=0)
    intensity: Optional[str] = Field(default=None, description='Short cue: "easy", "Z2", "RPE 3"')
    notes: Optional[str] = None

    model_config = ConfigDict(extra="forbid")


class HyroxSession(BaseModel):
    """A planned HYROX session in a week plan, next to ``workouts`` and ``strength_sessions``."""

    date: Date
    day_of_week: int = Field(..., ge=0, le=6, description="0=Monday, 6=Sunday")
    week_number: int = Field(..., ge=1)
    kind: HyroxSessionKind
    title: Optional[str] = None
    time_of_day: Optional[str] = Field(default=None, description="HH:MM; needed for same-day separation (H8)")
    duration_minutes: int = Field(..., gt=0)
    target_rpe: int = Field(..., ge=1, le=10, description="Session RPE; drives the load estimate")
    rounds: int = Field(default=1, ge=1)
    warmup: list[HyroxPrepItem] = Field(default_factory=list, description="Before the rounds (app WARM-UP)")
    segments: list[HyroxSegment] = Field(default_factory=list)
    cooldown: list[HyroxPrepItem] = Field(default_factory=list, description="After the rounds (app COOL-DOWN)")
    rest_between_rounds_seconds: Optional[int] = Field(default=None, ge=0)
    key_session: bool = False
    roxzone: Optional[bool] = Field(default=None, description=(
        "Watch: time the walk between exercises as its own ROXZONE step. On for race simulations and tests, off for "
        "normal sessions (then the watch's station times never count). None = on for full_sim / half_sim"))
    notes: Optional[str] = None
    id: str = Field(default_factory=lambda: f"h_{uuid.uuid4().hex[:8]}")
    status: str = Field(default="scheduled", description="scheduled | completed | skipped")

    model_config = ConfigDict(use_enum_values=True, extra="forbid")


class HyroxTrainingBlock(BaseModel):
    """HYROX focus for a range of plan weeks, aligned with the running phases (REF §9)."""

    start_week: int = Field(..., ge=1)
    end_week: int = Field(..., ge=1)
    focus: str = Field(..., pattern="^(foundation|specific_build|race_specificity|taper|deload)$")
    hyrox_sessions_per_week: int = Field(..., ge=0, le=3, description="H7: at most 3")
    allowed_kinds: list[HyroxSessionKind] = Field(default_factory=list)
    full_sim_week: Optional[int] = Field(default=None, ge=1, description="At most one full sim per block (H17)")
    notes: Optional[str] = None

    model_config = ConfigDict(use_enum_values=True, extra="forbid")

    @model_validator(mode="after")
    def _ordered(self) -> "HyroxTrainingBlock":
        if self.end_week < self.start_week:
            raise ValueError("end_week must be >= start_week")
        if self.full_sim_week is not None and not (self.start_week <= self.full_sim_week <= self.end_week):
            raise ValueError("full_sim_week must fall inside the block")
        return self
