"""HYROX schemas (spec docs/superpowers-optimized/specs/2026-11-28-hyrox-design.md).

HYROX is an add-on to the running + lifting pipeline. ``AthleteProfile.hyrox`` is optional; without it
nothing HYROX-specific runs. Full race equipment is assumed (D5, 2026-11-28), so no equipment is modelled.
"""

from __future__ import annotations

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
