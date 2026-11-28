# HX1–HX5 — HYROX in the Claude Code coach

Date: 2026-11-28 · Precedent: `2026-10-14-sp2-sp5-lifting-design.md` · Status: **approved 2026-11-28** (decisions below are final)

Domain truth: `research/by-claude/hyrox/01_hyrox_coaching_reference.md` (cited `REF §n`). The Gemini file is used only
through `03_gemini_audit.md`. Scope: `resilio/` package, CLI, skills, docs, tests. **No change in `backend/`, `apps/`, `packages/`.**

---

## Guiding principle (approved 2026-11-28)

HYROX is an **add-on to the existing running + lifting pipeline, not a parallel system**. One main coach (Head Coach)
plans for the hybrid athlete. HYROX adds a goal type, a profile section, a session type and rules; everything else reuses
what exists. Everything HYROX is gated on `goal.type == hyrox` or a `profile.hyrox` section.

## Approved decisions (2026-11-28)

### D1 — Goal model: A, with a constraint
The HYROX race is the single dominant goal (`goal.type = hyrox`). It **configures** the existing pipeline; it does not
replace it.
- Running is still planned by the current VDOT, volume-progression, 80/20 and guardrail logic, with HYROX targets: the
  goal run-pace bracket for race-pace work, long run ≤ ~90 min (H6), and the run share of total time (H5, reported).
- Lifting is still planned by the current lifting program, blocks and validator.
- The HYROX layer only adds `hyrox_sessions`, `hyrox_blocks` and the HYROX rules on top.
- A running race inside the block is a tune-up (week note + memory), not a second goal.

### D2 — Logging: A, plus station work counts in lifting volume
Strava activity + session RPE is the record for load and adherence. Hevy is read-only for HYROX; **nothing is written to
Hevy**. Station work from planned **or** completed `hyrox_sessions` adds hard sets to the existing lifting volume analysis
(`planned_volume`, `weekly_volume`, `lift volume`, the MRV warning in `validate_lifting_week`) with the same primary 1.0 /
secondary 0.5 logic, so lifting and HYROX cannot double-dose the legs. Mapping in `station_muscles.json` (see HX3).

### D3 — Strength program: changed
No new lifting goal, and `hypertrophy_athletic` is not forced. The existing `lifting.goal` values (`strength`,
`hypertrophy_athletic`, `maintenance`; `hypertrophy` also exists) are used. `hyrox_macro.md` says which one fits each
HYROX phase and archetype (e.g. foundation: `strength` or `hypertrophy_athletic`; specific build / race specificity /
taper: `maintenance`). **The athlete's chosen goal always wins**; the reference only drives the coach's proposal.

### D4 — Doubles / relay: A
`format` stored now; loads, pace table, analysis and validation are Singles-only in v1 (warning for other formats;
`result add` accepts Singles only).

### D5 — Substitutes: changed (TR3: always prescribe, never refuse, trace degradations)
Missing equipment never makes the plan fail. Fixed table `station_substitutes.json`:

| Station | Table substitutes | Source |
|---|---|---|
| sled_push | non-motorised treadmill push · heavy prowler · backward drag | REF §8 (tier E) |
| ski_erg | RowErg at matched RPE · bike at matched RPE | developer decision D5 (tier R) |
| row_erg | SkiErg at matched RPE · bike at matched RPE | developer decision D5 (tier R) |
| wall_balls (no target) | wall ball to a marked height · thruster | developer decision D5 (tier R) |
| sandbag_lunges | dumbbell front-rack lunge · kettlebell front-rack lunge | developer decision D5 (tier R) |
| farmers_carry | dumbbell farmers carry | developer decision D5 (tier R) |

- A table substitution is a validator **warning**, never an error, with a trace on the segment:
  `substitution: {station, substitute_key, source: "table" | "approved" | "pending_approval", reason}`.
- A substitute the coach invents outside the table goes into the week as `source: "pending_approval"` (warning). It is
  shown to the athlete with the week; when the athlete approves the week, `weekly-plan-apply` stores it once in
  `profile.hyrox.approved_substitutes` (`hyrox substitute approve`), and later weeks trace it as `"approved"`.
- **Sled pull has no table entry** (the developer list does not name one and REF gives none). Until one is added to the
  table, a sled pull the athlete cannot do follows the coach-invented path above.

### D6 — Knowledge JSON owner: A
`target_agent "Head Coach"` (the "main coach" vision). Shared agent enum unchanged; only `JSON_FILES` grows.

### D7 — Strava mapping: A
Name keywords only, non-run Strava types only; `Run` activities stay runs; no change for athletes without HYROX.

### Additional requirements (approved 2026-11-28)
- **R1 No regression.** A regression test with an existing-style running + lifting fixture athlete snapshots the macro
  plan, week JSON, validate-week output and load numbers, captured **before** HX1 code. They must be identical after
  every HX phase; the test runs in every phase gate.
- **R2 GoalType tables.** Explicit hyrox entries in every table listed in HX2, plus a test that iterates every `GoalType`
  value over every table, so a future goal type cannot break lookups. Inline tables are lifted to module constants
  (behavior-preserving) so the test can reach them.
- **R3 Skills extended, not forked.** `macro-plan-create`, `weekly-plan-generate`, `first-session`, `weekly-analysis`
  (and `weekly-plan-apply`) gain HYROX references and branches. No separate HYROX planning skill. Same approval protocol.
- **R4 One combined weekly view.** Runs, strength sessions and HYROX sessions in one week plan, one validate-week report,
  one load total, one calendar, and one `resilio week` output.

---

## Layout (mirrors CLI → `resilio/api` → `resilio/core`)

| Path | Role |
|---|---|
| `resilio/schemas/hyrox.py` | Enums + Pydantic models (profile, benchmarks, race result, session, segment, training block, reports) |
| `resilio/core/hyrox/__init__.py` | Package |
| `resilio/core/hyrox/divisions.json` | 26/27 loads, reps, targets, presets, penalties (REF §3) |
| `resilio/core/hyrox/run_pace_by_finish.json` | Finish bracket → avg run pace (REF §5.2) |
| `resilio/core/hyrox/elite_reference.json` | Top-100 Season 7 segment times (REF §5.3) |
| `resilio/core/hyrox/station_substitutes.json` | Fixed substitute table (D5) |
| `resilio/core/hyrox/station_muscles.json` | Station → landmark muscle groups for lifting volume (D2, HX3) |
| `resilio/core/hyrox/data.py` | Loaders + typed lookups (`race_load`, `bracket_pace`, `elite_time`, `substitutes_for`) |
| `resilio/core/hyrox/classify.py` | Activity name → HYROX sport type (D7) |
| `resilio/core/hyrox/analysis.py` | Pure functions: goal check, run decay, Roxzone share, compromised-run penalty, station gaps, limiter |
| `resilio/core/hyrox/prescription.py` | `validate_hyrox_week`, `validate_hyrox_blocks`, load estimate, target fill, segment display lines, adherence |
| `resilio/core/hyrox/store.py` | `HyroxStore(base_dir)`: race results in `data/hyrox/results/YYYY-MM-DD_<venue-slug>.yaml` |
| `resilio/api/hyrox.py` | `HyroxError(error_type, message, next_steps)`; profile, benchmarks, results, analysis, blocks, fill, estimate, adherence, `validate_week_hyrox` |
| `resilio/cli/commands/hyrox.py` | `resilio hyrox …` group, registered next to `lift` |
| `docs/knowledge/hyrox_coach_rules.json` + `docs/knowledge/schemas/hyrox_coach_rules.schema.json` | Rules H1–H25 |

Every JSON data file carries `source`, `tier`, `caveat` and `review_by` (plus `season` for rulebook data) so it can be
updated each June when the new rulebook lands.

---

## HX1 — Domain data + knowledge + activity types

### `divisions.json` (REF §3.1–3.2, Rulebook26)

```json
{
  "source": "HYROX Singles Rulebook 2026/27 (R1), verified in research/by-claude/hyrox/01 §3",
  "season": "2026/27", "review_by": "2027-06-30", "format": "singles", "tier": "rulebook",
  "run": {"segments": 8, "distance_m_each": 1000},
  "erg_presets": {"damper": 6, "rower_footplate": 4},
  "stations": [
    {"order": 1, "key": "ski_erg", "distance_m": 1000},
    {"order": 2, "key": "sled_push", "distance_m": 50, "layout": "4 x 12.5 m", "load_includes_sled": true},
    {"order": 3, "key": "sled_pull", "distance_m": 50, "layout": "4 x 12.5 m", "load_includes_sled": true},
    {"order": 4, "key": "burpee_broad_jump", "distance_m": 80},
    {"order": 5, "key": "row_erg", "distance_m": 1000},
    {"order": 6, "key": "farmers_carry", "distance_m": 200},
    {"order": 7, "key": "sandbag_lunges", "distance_m": 100},
    {"order": 8, "key": "wall_balls", "reps": 100}
  ],
  "divisions": {
    "women_open": {"sled_push_kg": 102, "sled_pull_kg": 78,  "farmers_kg_each": 16, "sandbag_kg": 10, "wall_ball_kg": 4, "wall_ball_target_m": 2.70},
    "women_pro":  {"sled_push_kg": 152, "sled_pull_kg": 103, "farmers_kg_each": 24, "sandbag_kg": 20, "wall_ball_kg": 6, "wall_ball_target_m": 2.70},
    "men_open":   {"sled_push_kg": 152, "sled_pull_kg": 103, "farmers_kg_each": 24, "sandbag_kg": 20, "wall_ball_kg": 6, "wall_ball_target_m": 3.00},
    "men_pro":    {"sled_push_kg": 202, "sled_pull_kg": 153, "farmers_kg_each": 32, "sandbag_kg": 30, "wall_ball_kg": 9, "wall_ball_target_m": 3.00}
  },
  "penalties": [
    {"code": "sandbag_off_shoulders", "seconds": 15},
    {"code": "lunge_knee_or_stand_tall", "seconds": 15},
    {"code": "bbj_after_warning", "seconds": 15},
    {"code": "implement_returned_incorrectly", "seconds": 30},
    {"code": "chalk_outside_sled_pull_and_farmers", "seconds": 120},
    {"code": "wrong_roxzone_arch", "seconds": 120},
    {"code": "incomplete_station", "result": "disqualification"}
  ],
  "notes": ["A third-party claim of 75 wall balls for Women Open is wrong; the rulebook says 100 for all divisions."]
}
```

### `run_pace_by_finish.json` (REF §5.2)
`{source: "Rivo run-pace analysis, 2025/26 season, ~700k results", tier: "D", caveat: "non-peer-reviewed; average of the
8 runs for all finishers in each 5-min bracket", review_by, brackets: [{min_s, max_s, pace_s_per_km: {men_open, women_open,
men_pro, women_pro}}]}`. Eleven brackets 55:00–1:49:59; `null` where REF has "—" (55:00–59:59 women). Example row:
`{"min_s": 4500, "max_s": 4799, "pace_s_per_km": {"men_open": 279, "women_open": 287, "men_pro": 266, "women_pro": 274}}`
(1:15–1:19 → 4:39 / 4:47 / 4:26 / 4:34).

### `elite_reference.json` (REF §5.3)
Top 100, Season 7, Rappelt26, tier A: men/women times for running 8 km, the 8 stations and Roxzone total. Note field:
"station times include the walk-in". Sled rows carry `"comparable_across_venues": false` (H20).

### `station_substitutes.json` (D5)
One entry per table row in D5: `{"substitutes": {"<station>": [{"key", "text", "needs": "<equipment field or null>",
"load_rule": "race_load_total | race_load_each | rpe_matched | none", "source", "tier"}]}}`. Keys: `nm_treadmill_push`,
`heavy_prowler`, `backward_drag` (sled_push); `row_erg_rpe`, `bike_rpe` (ski_erg); `ski_erg_rpe`, `bike_rpe` (row_erg);
`wall_ball_marked_height`, `thruster` (wall_balls); `db_front_rack_lunge`, `kb_front_rack_lunge` (sandbag_lunges);
`db_farmers` (farmers_carry). No sled_pull entry (see D5).

### Knowledge JSON `docs/knowledge/hyrox_coach_rules.json`
- Header: `schema_version "1.0"`, `target_agent "Head Coach"` (D6), `language "en"`, `last_updated "2026-11-28"`,
  `source_books: []`.
- 25 rules, one per REF §12 row. `rule_name "H<n> — <short name>"`, `condition`, `action`, `formula_or_value` (never
  "N/A": the number or the concrete rule, e.g. H7 `"≤ 3 HYROX-specific sessions/week; 2–3 station-focused in build"`),
  `source` = REF tags verbatim + `" (tier X)"`, `applies_to` ⊂ `["hyrox", "running", "lifting", "nutrition"]`.
- `confidence` mapping: B → strong; Rulebook → strong; A → moderate (all HYROX tier-A sources are observational, small-n
  or preprints, and REF says "associations, not cause"); C → moderate; D/E/R → weak. Mixed tiers → the **lower** mapping
  (H7 C+A → moderate, H8 B/C → moderate, H10 R+B → weak, H13 R+D → weak, H19 A+R → weak).
- `priority`: high = H1, H7, H8, H10, H13, H15, H17, H18, H19, H25 (placement, safety, goal); low = H22, H23 (fuelling);
  medium = the rest.
- `category`: Goal & Diagnosis (H1–H3, H13) · Intensity & Volume (H4–H6) · Session Placement (H7–H11) · Specificity
  (H12, H14, H16) · Simulations & Taper (H17, H18) · Race Rules (H15, H20) · Injury (H19, H24) · Pacing (H21) ·
  Fuelling (H22, H23) · Load Management (H25).
- Schema file `hyrox_coach_rules.schema.json` = `$ref common_rule.schema.json`, like the others. Add the file to
  `JSON_FILES` in `tests/backend/test_knowledge_jsons.py`.

### Activity types + multipliers (REF §11, tier R, **provisional**)
New `resilio.schemas.activity.SportType` members and `DEFAULT_MULTIPLIERS` rows in `resilio/core/load.py`:

| SportType | Value | Systemic | Lower body |
|---|---|---|---|
| `HYROX_SIM` | `hyrox_sim` (simulation / brick) | 1.00 | 0.85 |
| `HYROX_STATION` | `hyrox_station` (mixed station strength-endurance) | 0.75 | 0.70 |
| `HYROX_SLED` | `hyrox_sled` | 0.65 | 0.60 |
| `HYROX_LUNGE_WB` | `hyrox_lunge_wb` | 0.70 | 0.85 |
| `SKI_ERG` | `ski_erg` | 0.85 | 0.20 |
| `ROW_ERG` | `row_erg` | 0.90 | 0.40 |

Code comment on the block: `# PROVISIONAL — HYROX ref §11 (tier R). Calibrate with session RPE and next-day run quality.`
Same flag in the `docs/coaching/methodology.md` multiplier table (new rows + one-line caveat). `load.py` docstring count
("13 canonical sport types") updated to 19. The strength-only adjustments in `adjust_multipliers` do not apply.
`resilio/core/notes.py` default-RPE table: HYROX family → 7 (same as `crossfit`, today's mapping for these activities);
ergs fall through to the existing default 5. Used only when an activity has no RPE and no HR.

### Classification (`resilio/core/hyrox/classify.py`, D7)
`classify_hyrox(strava_type: str, name: str) -> SportType | None`, called from `normalize_sport_type` before the alias
lookup when `strava_type.lower()` (or `sub_type`) ∈ `{hiit, highintensityintervaltraining, workout, crossfit,
weighttraining, rowing, virtualrow}`. Lower-cased name, keyword families:

| Family | Keywords |
|---|---|
| sim | `simulation`, `sim`, `brick` (word-boundary match) |
| sled | `sled`, `prowler` |
| lunge_wb | `lunge`, `wall ball`, `wallball`, `wall-ball` |
| ski | `ski erg`, `skierg`, `ski-erg` |
| row | `row erg`, `rowerg`, `concept2`, `c2 row` |
| generic | `hyrox`, `roxzone` |

Rules, first match wins: a sim keyword → `hyrox_sim`; exactly one station family → that type (sled → `hyrox_sled`,
lunge_wb → `hyrox_lunge_wb`, ski → `ski_erg`, row → `row_erg`); ≥ 2 station families, or generic only → `hyrox_station`;
nothing → `None` (existing alias path, unchanged). `normalize_sport_type` gains an optional `name` argument and
`normalize_activity` passes `raw.name`. Historical activities keep their stored type; an HX1 task checks whether a
re-sync re-normalizes them and documents the answer.

Other code keyed by sport value (dashboard, notes, analysis) is audited in HX1 by grepping for `"crossfit"`; every table
that would raise `KeyError` gets the new values, and `.get` tables with a safe default are left alone.

---

## HX2 — Profile, goal, race results, analysis

### Schemas (`resilio/schemas/hyrox.py`)

```python
class HyroxLevel(str, Enum): OPEN = "open"; PRO = "pro"
class HyroxSex(str, Enum): WOMEN = "women"; MEN = "men"
class HyroxFormat(str, Enum): SINGLES = "singles"; DOUBLES = "doubles"; RELAY = "relay"
class DoublesCategory(str, Enum): WOMEN = "women"; MEN = "men"; MIXED = "mixed"
class HyroxArchetype(str, Enum): RUNNER = "runner"; STRENGTH = "strength"; GENERALIST = "generalist"; BEGINNER = "beginner"
class HyroxStation(str, Enum):
    SKI_ERG = "ski_erg"; SLED_PUSH = "sled_push"; SLED_PULL = "sled_pull"; BURPEE_BROAD_JUMP = "burpee_broad_jump"
    ROW_ERG = "row_erg"; FARMERS_CARRY = "farmers_carry"; SANDBAG_LUNGES = "sandbag_lunges"; WALL_BALLS = "wall_balls"
class BenchmarkTest(str, Enum):
    RUN_1K_FRESH = "run_1k_fresh"; SKI_1000M = "ski_1000m"; ROW_1000M = "row_1000m"; WALL_BALLS_100 = "wall_balls_100"
    SLED_PUSH_50M = "sled_push_50m"; SLED_PULL_50M = "sled_pull_50m"; FARMERS_200M = "farmers_200m"
    LUNGES_100M = "lunges_100m"; PFT = "pft"

class HyroxEquipment(BaseModel):
    sled_and_turf: bool = False
    sled_surface: Optional[str] = None           # free text; sled benchmarks must name a surface (H20)
    ski_erg: bool = False
    row_erg: bool = False
    wall_ball_target_m: Optional[float] = None   # 2.70 | 3.00 | None
    wall_ball_kg: Optional[float] = None
    sandbag_kg: Optional[float] = None
    kettlebells_kg: list[float] = []             # pairs available
    treadmill: bool = False

class StationBenchmark(BaseModel):
    test: BenchmarkTest
    date: date
    seconds: int = Field(gt=0)
    load_kg: Optional[float] = None
    surface: Optional[str] = None                # required for sled tests (validator)
    damper: Optional[int] = None                 # ergs
    breaks: Optional[str] = None                 # wall balls, e.g. "25-25-25-25"
    drops: Optional[int] = None                  # lunges: sandbag drops (H15)
    notes: Optional[str] = None

class ApprovedSubstitute(BaseModel):
    text: str
    approved_on: date

class HyroxProfile(BaseModel):
    level: HyroxLevel
    sex_category: HyroxSex
    format: HyroxFormat = HyroxFormat.SINGLES
    doubles_category: Optional[DoublesCategory] = None
    archetype: Optional[HyroxArchetype] = None
    equipment: HyroxEquipment = HyroxEquipment()
    double_days_possible: bool = False
    benchmarks: list[StationBenchmark] = []
    approved_substitutes: dict[HyroxStation, ApprovedSubstitute] = {}
    notes: Optional[str] = None
    # property division -> "<sex_category>_<level>", e.g. "men_open"
```

`AthleteProfile.hyrox: Optional[HyroxProfile] = None` (backward compatible; existing YAML loads unchanged).
`Goal` gains `division: Optional[str] = None` (checked against `divisions.json` keys when `type == hyrox`).

### Goal type `hyrox`
- `HYROX = "hyrox"` in **both** `resilio/schemas/profile.py::GoalType` and `resilio/schemas/plan.py::GoalType`.
- `resilio goal set --type hyrox --date YYYY-MM-DD --time H:MM:SS --division men_open`. `--division` defaults to
  `profile.hyrox.division`; both missing → validation error. The VDOT-for-goal step (keyed on race distance) is skipped
  for hyrox and replaced by the H13 check below; the output carries `hyrox_goal_check`.
- Every `GoalType` / race-type keyed table found in the scan gets an explicit hyrox branch (no silent default):

| Location | Hyrox entry | Source |
|---|---|---|
| `core/plan.py::_get_minimum_weeks` | 8 | REF §9.1 (8-week version needs an existing base) |
| `core/plan.py::_get_phase_percentages` | base .25, build .375, peak .25, taper .125 | REF §9.1 16-week template (4/6/4/2) |
| `cli/commands/goal.py` default horizon | 16 weeks | REF §9.1 |
| `cli/commands/goal.py` race-distance maps (2 places) | not reached: hyrox branch runs first | — |
| `core/validation/validation.py::PHASE_STANDARDS` | base (3,4), build (4,6), peak (2,4), taper (1,2) | REF §9.1 16- and 12-week versions |
| `core/validation/validation.py` `RECOMMENDED_CTL` / typical duration | CTL check skipped for hyrox (no sourced CTL target); duration "12–16 weeks" | REF §9.1 |
| `core/guardrails/volume.py::goal_adjustments` | `.get` default 1.0 — unchanged, documented | — |
| `core/guardrails/recovery.py` race-distance branch | no HYROX recovery-days source → existing default branch, documented | — |

R2: the inline tables (`goal.py` horizons, `validation.py` `PHASE_STANDARDS` / `RECOMMENDED_CTL` /
`TYPICAL_TRAINING_DURATION`) are lifted to module constants without changing values, and
`tests/unit/test_goal_type_tables.py` iterates every `GoalType` value (both enums) over every table: each lookup either
returns an explicit entry or the table is documented as `.get`-with-default. A new enum value without entries fails it.

### Goal check (H13) — `analysis.goal_check(vdot, division, target_s)`
1. `bracket_pace(division, target_s)` from `run_pace_by_finish.json`; outside the table or `null` → `status: "no_reference"`.
2. T pace = midpoint of `calculate_training_paces(vdot).threshold_pace_range` (s/km).
3. Plausible run-pace band = `[T / 0.88, T / 0.80]` s/km (REF §5.2: race run speed ≈ 0.80–0.88 × T speed).
4. `status`: `needs_faster_running` (goal pace faster than `T / 0.88`; `gap_s_per_km` reported) · `plausible` ·
   `runs_not_limiting` (goal pace slower than `T / 0.80`). The report carries the bracket, band, VDOT used, sources and
   the tier D/R caveat.

VDOT source: approved baseline VDOT, else the latest estimate; none → `status: "no_vdot"` with a next step.

### Race results (manual only)
`HyroxRaceResult {date, venue, division, format (singles only in v1), total_s, runs_s: list[int] (8), stations_s:
dict[HyroxStation, int] (all 8), roxzone_s, source: "athlete_provided", notes}`.
- `resilio hyrox result add --file result.json [--replace]` · `result list` · `result show --date D`.
- Validation: 8 runs and 8 stations, all > 0; `|sum(runs) + sum(stations) + roxzone − total| > 10 s` → warning
  (result pages round), not error. Same date + venue already stored → error unless `--replace`; the old file moves to
  `data/hyrox/results/archive/<name>_<YYYY-MM-DD>.yaml`, never deleted.
- **No scraping or fetching** of results.hyrox.com or any third-party site (HYROX cease-and-desist letters, Oct 2026). The
  help text says the athlete pastes their own splits.

### Analysis (pure, `core/hyrox/analysis.py`)
- `run_decay_pct(runs) = (mean(runs[1:8]) − runs[0]) / runs[0] × 100`.
- `roxzone_share = roxzone_s / total_s`; `above_elite_reference = share > 0.07` (Rappelt26: ~7 % in elites). Reported, not graded.
- `compromised_run_penalty_s = mean(runs[1:8]) − baseline`; baseline = latest `run_1k_fresh` benchmark, else Run 1
  (flagged `baseline: "run_1"`). The FTL reference (+20–30 s/km, tier C) is printed for context.
- `station_gaps(result, sex)` = station − elite reference per station; sled rows marked `comparable: false` and left out of
  totals (H20).
- `limiter(result)` (tier R, provisional): `peer_run_gap = avg_run_pace − bracket_pace(division, total_s)`.
  `≤ −10 s/km` → `stations` (runs faster than peers who finish in the same time), `≥ +10 s/km` → `engine`, else
  `balanced`. The ±10 s/km cut-offs are constants marked `# PROVISIONAL (R)`. A percentile version waits for the
  Fernández-Navarrete 2026 full text (REF §5.1).
- Sled benchmark trend: only within the same athlete **and** the same `surface` string; different surfaces are not compared.
- CLI: `resilio hyrox analyze [--date D]` (latest result by default) → decay, Roxzone share, penalty, gaps, limiter, and the
  H2/H3 rule text that applies.

### Profile + benchmarks CLI
- `resilio hyrox profile get` · `resilio hyrox profile set` with flags for every field above (`--level`, `--sex`,
  `--format`, `--doubles-category`, `--archetype`, `--sled-turf/--no-sled-turf`, `--sled-surface`,
  `--ski-erg/--no-ski-erg`, `--row-erg/--no-row-erg`, `--wall-ball-target`, `--wall-ball-kg`, `--sandbag-kg`,
  `--kettlebells-kg 16,24`, `--treadmill/--no-treadmill`, `--double-days/--no-double-days`).
- `resilio hyrox benchmark add --test T (--seconds S | --time MM:SS) --date D [--load-kg] [--surface] [--damper]
  [--breaks] [--drops]` · `benchmark list`. Sled tests without `--surface` → validation error (H20).
- `resilio hyrox substitute approve --station S --text "…"` (the main agent runs it only after the athlete agreed).
- `resilio hyrox divisions [--division D]` · `resilio hyrox pace --division D --time H:MM:SS` · `resilio hyrox goal-check`.

---

## HX3 — Prescription + validation

### Session schema (`WeekPlan.hyrox_sessions: list[HyroxSession] = []`)

```python
class HyroxSessionKind(str, Enum):
    BRICK = "brick"; HALF_SIM = "half_sim"; FULL_SIM = "full_sim"; STATION_CAPACITY = "station_capacity"
    SLED_INTERVALS = "sled_intervals"; ERG_THRESHOLD = "erg_threshold"; TECHNIQUE = "technique"

class SegmentType(str, Enum): RUN = "run"; STATION = "station"; REST = "rest"

class PaceSource(str, Enum):
    VDOT_EASY = "vdot_easy"; VDOT_THRESHOLD = "vdot_threshold"; VDOT_INTERVAL = "vdot_interval"; GOAL_BRACKET = "goal_bracket"

class SubstitutionTrace(BaseModel):
    station: HyroxStation
    substitute_key: str                             # table key, or "custom"
    text: str
    source: Literal["table", "approved", "pending_approval"]
    reason: str                                     # e.g. "no sled_and_turf in profile equipment"

class HyroxSegment(BaseModel):
    segment_type: SegmentType
    station: Optional[HyroxStation] = None          # required when segment_type == station
    substitution: Optional[SubstitutionTrace] = None  # D5 trace, set by fill-targets or the coach
    distance_m: Optional[int] = None
    reps: Optional[int] = None
    duration_seconds: Optional[int] = None
    load_pct_of_race: Optional[int] = None          # 100 = race load; 120 = heavier
    load_kg: Optional[float] = None                 # filled from divisions.json × pct; never typed by hand
    pace_source: Optional[PaceSource] = None        # run segments
    pace_s_per_km: Optional[int] = None             # filled from VDOT or goal bracket
    split_s_per_500m: Optional[int] = None          # ergs, filled from the athlete's 1k test
    damper: Optional[int] = None
    target_rpe: Optional[int] = Field(None, ge=1, le=10)
    rest_after_seconds: Optional[int] = None
    notes: Optional[str] = None

class HyroxSession(BaseModel):
    date: date
    day_of_week: int = Field(ge=0, le=6)
    week_number: int = Field(ge=1)
    kind: HyroxSessionKind
    title: Optional[str] = None
    time_of_day: Optional[str] = None               # HH:MM; needed for the same-day separation check
    duration_minutes: int = Field(gt=0)
    target_rpe: int = Field(ge=1, le=10)            # session RPE → load estimate
    rounds: int = Field(1, ge=1)
    segments: list[HyroxSegment] = []
    rest_between_rounds_seconds: Optional[int] = None
    key_session: bool = False
    notes: Optional[str] = None
    id: str = Field(default_factory=lambda: f"h_{uuid.uuid4().hex[:8]}")
    status: str = "scheduled"
```

Run segments of bricks are **not** counted in `target_volume_km` (that stays the `workouts` total, as for strength
sessions); validate-week reports `hyrox_run_km` separately.

### Macro blocks (`MasterPlan.hyrox_blocks: list[HyroxTrainingBlock] = []`)

```python
class HyroxTrainingBlock(BaseModel):
    start_week: int = Field(ge=1)
    end_week: int = Field(ge=1)                     # >= start_week
    focus: Literal["foundation", "specific_build", "race_specificity", "taper", "deload"]
    hyrox_sessions_per_week: int = Field(ge=0, le=3)   # H7
    allowed_kinds: list[HyroxSessionKind]
    full_sim_week: Optional[int] = None             # at most one per block (H17)
    notes: Optional[str] = None
```

Focus ↔ running `PlanPhase`: foundation ↔ base, specific_build ↔ build, race_specificity ↔ peak, taper ↔ taper,
deload ↔ recovery (mismatch → warning). `validate_hyrox_blocks(blocks, plan, race_date)`: weeks more than 12 weeks before
the race in a foundation block allow only `technique` (H1); `full_sim_week` must end ≥ 14 days before the race (H17); the
last block must be `taper` and cover the final 1–2 weeks (H18). CLI `resilio hyrox blocks set --file` · `blocks get`
(mirrors `lift blocks`).

### Target fill — `resilio hyrox fill-targets --file week.json [--overwrite]`
Like `lift suggest-loads`. Station `load_kg = race_load(division, station) × load_pct_of_race / 100`, rounded to 0.5 kg;
wall ball, sandbag and kettlebell loads snap to the athlete's available implement, else stay null with a reason.
Equipment check (D5): a station the athlete cannot do gets the first table substitute whose `needs` the profile meets
(an approved substitute takes precedence), with a `substitution` trace; loads follow the substitute's `load_rule`
(`race_load_total` → total of the race load, `race_load_each` → per hand, `rpe_matched` → no load, target RPE kept).
No table entry and nothing approved → the segment is left for the coach, who writes a `pending_approval` substitute. Run
`pace_s_per_km` from `pace_source` (VDOT zones via `calculate_training_paces`, or `bracket_pace(goal)`). Erg
`split_s_per_500m` = latest 1k benchmark average per 500 m (no benchmark → null, "prescribe by RPE"). The report lists
every filled and unfilled field with its source. It never writes a number without a source.

### Validator — `validate_hyrox_week(week, profile, ctx) -> HyroxValidationResult`
Result: `errors`, `warnings`, `planned_load`, `hyrox_run_km`, `run_time_share`, `hard_time_share`.
`ctx`: race date, ACWR, the block for this week, full sims already planned in the block, reference week minutes (last
non-taper week), active knee/tendon memory flag, calendar default run and strength times.
Wired into `resilio/api/plan.py::validate_week_plan` exactly like lifting (`if week.get("hyrox_sessions")`); the output
adds `hyrox_planned_load`.

| # | Check | Level | Rule |
|---|---|---|---|
| V1 | Week has `hyrox_sessions` but the profile has no `hyrox` section, or the division is unknown | error | — |
| V2 | More than 3 HYROX sessions in the week (all kinds count) | error | H7, Ketzer26 |
| V3 | A station needs equipment the athlete lacks: substituted from the table or an approved substitute → warning with the trace; `pending_approval` → warning "athlete approval needed with this week"; missing equipment and no substitution at all → warning "unprescribable as written, add a substitution" (never an error, TR3) | warning | D5 |
| V4 | Sandbag lunges at ≥ 100 % race load, or ≥ 75 wall balls in one session, 1–2 days before a key run (`key_workout`, or long_run / tempo / intervals / race) | error | H10 |
| V5 | Same day as a run or strength session: < 3 h apart → error; 3–6 h → warning; a time missing → warning "cannot check" | error / warning | H8 |
| V6 | `full_sim` < 14 days before the race, or a second full sim in the same block | error | H17 |
| V7 | `target_systemic_load_au == 0` with HYROX sessions → error; below the planned HYROX load → warning | error / warning | load model |
| V8 | Sled-only session the day before a key run: allowed, warning "moderate volume only" | warning | H11, REF §10 |
| V9 | BBJ segment in a session that also has a continuous run or erg segment ≥ 30 min | warning | H9 (30 min cut-off: R) |
| V10 | More than 2 sessions at Z4–5, counting bricks and sims at race pace (HYROX `target_rpe ≥ 7` + quality runs) | warning | REF §10 |
| V11 | Week inside the last 14 days before the race: HYROX + run minutes not 40–60 % below the reference week | warning | H18 |
| V12 | ACWR > 1.3 and the HYROX session count is not below last week's | warning | H25 |
| V13 | Active knee/tendon flag and lunges or BBJ present | warning | H19 |
| V14 | Race ≤ 21 days away and no `lunges_100m` benchmark at race load with `drops == 0` | warning | H15 |
| V15 | Erg segment in a sim, brick or erg_threshold with `damper` ≠ 6 | warning | H14 |
| V16 | Profile format is not singles | warning | D4 |
| V17 | Station segment with null `load_kg`, or run segment with null pace, after fill | warning | "prescribe by RPE" |
| V18 | Session kind not in the block's `allowed_kinds`, or more sessions than `hyrox_sessions_per_week` | warning | macro |
| V19 | HYROX goal and a `long_run` workout planned > 90 min (estimated duration) | warning | H6 (D1) |
| V20 | Planned hard sets per muscle group (lifting + HYROX stations, D2) above the hybrid-adjusted MRV | warning | existing lifting rule |

Sled sessions never count as a legs day for the existing lifting placement rule (H11); `validate_lifting_week` does not
change. Report-only fields, so no thresholds are invented: `run_time_share` (H5 ≈ 50 %) and `hard_time_share` (H4 ≈ 20 %).

### Station work in lifting volume (D2)
`station_muscles.json` (tier R, provisional; muscles from REF §8) maps stations to the existing landmark groups:

| Station | Primary (1.0) | Secondary (0.5) |
|---|---|---|
| sled_push | quads | glutes, calves |
| sled_pull | back | hamstrings, glutes, grip |
| sandbag_lunges | quads, glutes | hamstrings, core |
| wall_balls | quads | glutes, shoulders |
| farmers_carry | grip | core, back |
| ski_erg, row_erg, burpee_broad_jump | not counted (aerobic / power) | — |

One station segment = 1 hard set per round (`# PROVISIONAL (R)`); `rpe_matched` substitutes (ergs, bike) count nothing,
load-based substitutes count like their station. `grip` has no landmark in `volume_landmarks.json`, so it is reported as
a count with no MEV/MAV/MRV status (nothing invented). Wiring:
- Planned: `resilio/core/lifting/prescription.py::planned_volume` gains an optional `hyrox_sessions` argument;
  `validate_week_lifting` passes the week's `hyrox_sessions` (V20 uses the combined total). When the week has no HYROX
  sessions the argument is empty and the result is identical (R1).
- Completed: `lift volume --week-start D` adds the segments of planned HYROX sessions that adherence matched to an
  activity in that week (Strava has no per-station detail). Output gains a `hyrox_sets` breakdown only when non-zero.

### One combined weekly view (R4)
- `plan validate-week`: one report. For weeks with `hyrox_sessions` the data gains `week_planned_load: {runs, strength,
  hyrox, total}` (systemic and lower body; runs and strength from the same RPE × duration × multiplier path), next to
  the existing fields. Weeks without HYROX keep exactly today's output.
- `resilio week` and `resilio plan week`: `hyrox_sessions` appear in the same week payload as `workouts` and
  `strength_sessions` (key present only when non-empty).
- Calendar: one sync covers runs, gym and HYROX events.

### Load estimate
`estimate_session_load(session) -> (systemic_au, lower_body_au)` = `calculate_base_effort_tss(target_rpe,
duration_minutes)` × the kind's multipliers: brick / half_sim / full_sim → `hyrox_sim`; sled_intervals → `hyrox_sled`;
station_capacity → `hyrox_lunge_wb` if ≥ 50 % of station segments are lunges or wall balls, else `hyrox_station`;
erg_threshold → ski/row multipliers weighted by segment distance; technique → `hyrox_station` (a low RPE keeps it small).
CLI `resilio hyrox estimate-load --file week.json`, or `--kind K --minutes M --rpe R` for macro targets. The macro skill
uses it so `target_systemic_load_au` includes HYROX work.

### Calendar
`build_hyrox_event` in `core/calendar_sync.py`: title `🏁 HYROX · <title or kind>`; start = `time_of_day`, else the
strength default time for that weekday; description = one line per round, e.g.
`1 km @ 4:50/km → Sled push 50 m @ 152 kg → 1 km @ 4:50/km → Wall balls 50 @ 6 kg (3.00 m)`, then
`×3, 2 min between rounds`, the RPE target and notes. UID via `_resilio_uid(date, "hyrox", week)`. `calendar sync
--dry-run` lists them.

### Adherence — `resilio hyrox adherence --week N`
Stored activities for the week. Each planned session is matched once: same date first, then ±1 day. Candidates rank
exact HYROX type for the kind > any HYROX or erg type > generic (`crossfit`, `strength`, `other` from a non-run Strava
type, D7). Report per session: activity id and name, match quality (`exact | family | generic`), duration vs plan, RPE vs
plan; then missing sessions and unplanned HYROX activities. Optional Hevy detail (D2): a Hevy workout on the same date
with distance sets for sled or carry templates is listed under the session.

---

## HX4 — Skills + docs

- `docs/training_books/hyrox_reference.md`: trimmed copy of REF 01 (evidence tiers kept; the resource directory linked,
  not copied).
- `docs/coaching/hyrox_methodology.md` (like `lifting_methodology.md`): philosophy, diagnosis (archetype + limiter),
  periodization and compressed versions, weekly templates, placement rules, station playbook (tiers shown), taper, pacing,
  fuelling, injury monitoring, provisional multipliers.
- Skills are **extended, not forked** (R3): HYROX is a reference file plus a branch ("if goal type is hyrox …") inside each
  existing skill; same approval protocol; no new planning skill.
- `.claude/skills/macro-plan-create/references/hyrox_macro.md`: phase mapping, `hyrox blocks set`, load targets with
  `hyrox estimate-load`, sim placement, and the lifting goal table (D3): which existing `lifting.goal` fits each HYROX
  phase × archetype (e.g. foundation → `strength` or `hypertrophy_athletic`; specific build / race specificity / taper →
  `maintenance`), proposed to the athlete; the athlete's choice wins; a goal change at a block boundary is a program change
  (one `lift push` after approval).
- `.claude/skills/weekly-plan-generate/references/hyrox_weekly.md`: session library → `HyroxSession` JSON examples,
  `fill-targets`, placement rules, what each validator message means.
- `first-session`: HYROX intake (level, sex category, format, race date + target time, archetype, equipment, benchmarks,
  pasted previous result → `result add`, double days). Factual items batched; injury questions paced.
- `weekly-analysis`: HYROX section (`hyrox adherence`, run decay on any sim, station work vs plan, logged RPE).
- `weekly-plan-apply`: validation now covers HYROX; after week approval it stores `pending_approval` substitutes
  (`hyrox substitute approve`); no Hevy push for HYROX.
- Every skill change mirrored in `.agents/skills/`. `CLAUDE.md` + `AGENTS.md`: a "HYROX" section after "Lifting (Hevy)"
  (data, planning, rules) and a methodology list entry. `docs/coaching/cli/cli_hyrox.md` + link in
  `docs/coaching/cli/index.md`.
- Contract test `tests/integration/test_skill_hyrox_contract.py`: every `resilio hyrox` command named in the skills exists
  in the CLI, and both skill trees name the same commands (like the lifting contract).

## HX5 — End-to-end

Fixture athlete: Men Open, singles, race 12 weeks out (dates from the existing date helpers in a far-future window, no
`freeze_time`), runner archetype, approved VDOT, equipment ski + row + treadmill + wall ball 6 kg / 3.00 m, **no sled**.
Flow in a `tmp_path` repo with a `.git` marker: profile + `hyrox profile set` → `goal set --type hyrox` (goal check
present) → macro with `hyrox_blocks` (foundation / specific_build / race_specificity / taper) plus the athlete's lifting
blocks → week 1 JSON with runs, strength sessions and HYROX sessions (technique + brick with a sled push) →
`hyrox fill-targets` substitutes the sled push from the table with a trace → `plan validate-week` passes with a V3
warning → `week_planned_load.total > 0`, `target_systemic_load_au > 0`, and lifting planned volume includes station
sets → `calendar sync --dry-run` shows runs, gym and HYROX events → `hyrox adherence --week 1`. A sled-pull segment with no
substitution gives a warning, never an error (TR3). Dashboard loaders read the plan without error.

---

## Error handling
API functions return model | `HyroxError(error_type, message, next_steps)`, mapped to the existing exit codes
(`validation`, `not_found`, `config` for a missing hyrox profile). A missing or malformed data file → `config` error that
names the file.

## Testing (per layer; no network anywhere)

| File | Covers |
|---|---|
| `tests/unit/test_hyrox_data.py` | JSON files load; 4 divisions × all loads equal REF §3.1; bracket lookup edges (55:00, 1:49:59, outside, null); substitutes |
| `tests/unit/test_hyrox_classify.py` | keyword table, first-match order, run types untouched, no-keyword HIIT stays crossfit, `Workout` stays strength |
| `tests/unit/test_load.py` (extend) | 6 new multipliers; existing rows unchanged |
| `tests/unit/test_normalization.py` (extend) | name passed through; existing aliases unchanged |
| `tests/backend/test_knowledge_jsons.py` (list entry) | hyrox rules file passes every existing check; 25 rules |
| `tests/unit/test_hyrox_schemas.py` | profile round-trip; `AthleteProfile` without `hyrox` loads; division property; sled benchmark needs surface; session/segment validation |
| `tests/unit/test_hyrox_analysis.py` | decay, Roxzone share, penalty with/without fresh 1k, station gaps exclude sleds, limiter cut-offs, goal-check bands (worked example T 4:00 → 4:33–5:00) |
| `tests/unit/test_hyrox_store.py` | result add/list/show, duplicate → error, `--replace` archives |
| `tests/unit/test_hyrox_prescription.py` | V1–V20, one pass + one fail each; substitution traces; load estimate per kind; fill-targets sources and nulls |
| `tests/unit/test_hyrox_api.py`, `tests/unit/test_hyrox_cli.py` | envelopes, exit codes; CLI tests `chdir` to `tmp_path` with `.git` |
| `tests/unit/test_plan.py`, `test_api_plan.py`, `test_validation_api.py` (extend) | hyrox entries in goal tables; `validate_week_plan` wiring; a week without `hyrox_sessions` is unchanged |
| `tests/unit/test_calendar_sync.py` (extend) | HYROX event title, description, UID |
| `tests/integration/test_skill_hyrox_contract.py` | skills ↔ CLI contract, both trees |
| `tests/integration/test_hyrox_e2e.py` | HX5 flow |
| `tests/integration/test_no_regression_running_lifting.py` + `tests/fixtures/regression/` | R1: running + lifting athlete (no `hyrox`); macro plan, week JSON, validate-week output, load numbers equal golden files captured before HX1 |
| `tests/unit/test_goal_type_tables.py` | R2: every `GoalType` value × every goal-keyed table |
| `tests/unit/test_lifting_prescription.py` (extend) | D2: station sets added with 1.0/0.5 weights; no HYROX sessions → identical volume |

Gate per phase: `poetry run pytest tests/unit tests/integration -q` and
`poetry run pytest tests/backend/test_knowledge_jsons.py -q` green (the known pre-existing failures listed in
`backend/CLAUDE.md` excepted), including the R1 regression test (no change for athletes without `hyrox`).

## Non-goals (v1)
Doubles/relay prescription (D4), results scraping, HYROX writes to Hevy (D2), a new lifting goal (D3), percentile tables,
multiplier calibration, dashboard HYROX views, backend agents, nutrition plans beyond the methodology text.

## Open items to re-check later
- Sled pull substitute: none in the table (D5); add one when the developer picks it.
- Historical activities: `resilio sync` skips Strava ids already stored (`core/workflows.py`, existing-id index), so
  past HYROX sessions keep their old type (`crossfit` / `strength` / `other`). A reclassify command is out of scope for v1;
  adherence (HX3) still matches them as `generic` (checked 2026-11-28).
- Full texts: Fernández-Navarrete 2026 (percentiles → limiter v2), Davids 2026, the "80/20 for HYROX" review.
- Multipliers: calibrate after ~8 weeks of logged session RPE and next-day run quality.
- Rulebook 2027/28 (June 2027): update `divisions.json` and bump `season`.
