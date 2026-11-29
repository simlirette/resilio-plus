# Claude Code prompt — add HYROX to the Resilio coach

Paste everything below the line into Claude Code, opened at the repo root.

---

You are developing the **Claude Code coach** (`resilio/` package, CLI, skills, docs). This is a development session, not a coaching session. **Do not touch `backend/`, `apps/` or `packages/`**: the backend is frozen (`BACKEND_FROZEN.md`).

## Objective

Add **HYROX** as a first-class sport in the coach, integrated the way running and lifting already are. The coach must be able to:
- onboard a HYROX athlete (division, format, race date, target time, equipment, prior splits);
- diagnose their limiter (engine vs stations);
- build a macro plan and weekly plans that combine running, strength (Hevy) and HYROX station/brick sessions;
- validate those weeks with HYROX placement and safety rules;
- count HYROX sessions in the two-channel load model;
- review execution and race results.

## Source material (already in the repo — this is the domain truth, do not re-research)

Read these first, in this order:
1. `research/by-claude/hyrox/README.md` — summary and the integration map.
2. `research/by-claude/hyrox/01_hyrox_coaching_reference.md` — the methodology. Key sections: §1 profile inputs, §3 rules/loads, §5.2 goal-time → run-pace table, §6 tests + derived metrics, §7–10 sessions/periodization/weekly templates/placement rules, §11 load multipliers, §12 rules H1–H25 (condition → action, with evidence tier).
3. `docs/superpowers-optimized/specs/2026-10-14-sp2-sp5-lifting-design.md` — **the precedent**. Mirror its structure: CLI → `resilio/api` → `resilio/core`, Pydantic schemas in `resilio/schemas`, optional profile section, macro blocks, `validate-week` wiring, skills + CLAUDE.md + methodology doc, tests per layer.

Then inspect only what you need, with targeted greps: `resilio/schemas/{common,activity,plan,profile,lifting}.py`, `resilio/core/load.py` (sport multipliers), `resilio/core/plan.py`, `resilio/core/lifting/prescription.py` (validation pattern), `resilio/cli/commands/{goal,lift,plan}.py`, `docs/knowledge/` + `docs/knowledge/schemas/` + `tests/backend/test_knowledge_jsons.py` (knowledge JSON conventions), `.claude/skills/{macro-plan-create,weekly-plan-generate,first-session,weekly-analysis}/` (references pattern), `docs/coaching/methodology.md` (sport multiplier table).

Ignore the Gemini file except through `research/by-claude/hyrox/03_gemini_audit.md`: several of its claims are wrong.

## Workflow (Superpowers-optimized)

**Session 1 = design only.** Brainstorm → write the spec → write the plan → **STOP**.
1. Write `docs/superpowers-optimized/specs/<today>-hyrox-design.md` in the same format as the lifting spec, with phases HX1–HX5 (below), exact schemas, CLI surface, file layout, validation rules, test list.
2. List the **product decisions** at the top of the spec as questions with your recommendation marked "reco" (see "Decisions to surface"). Do not decide them silently.
3. Write `docs/superpowers-optimized/plans/<today>-hyrox.md` (task-level implementation plan, one phase per future session, each phase ending green).
4. STOP and wait for approval. Do not write code in session 1.

**Later sessions**: one phase per session, branch `feat/hyrox-hxN`, conventional commits, push after each commit, all tests green at the end of each phase (`poetry run pytest tests/unit tests/integration -q` plus the knowledge-JSON test). Update `session-log.md` at the end.

## Phases to specify

**HX1 — Domain data + knowledge**
- `resilio/core/hyrox/divisions.json`: 26/27 loads, reps, wall-ball targets, damper preset, penalties (from reference §3; note the source and season so it can be updated each June).
- `resilio/core/hyrox/run_pace_by_finish.json`: reference §5.2 table (division × finish bracket → avg run pace), with its source and the "non-peer-reviewed" caveat.
- `docs/knowledge/hyrox_coach_rules.json` + schema in `docs/knowledge/schemas/`, from rules H1–H25 (map tier A/B → strong or moderate, C → moderate, D/E/R → weak; keep `source`). Must pass the existing knowledge-JSON tests.
- New activity/sport types for HYROX sessions (brick/simulation, station strength-endurance, sled, lunge/wall-ball, SkiErg, RowErg), the provisional multipliers from §11, and the mapping of Strava activity types/names ("HIIT", "Workout", "Crossfit", names containing "hyrox"/"sled"/"wall ball"/"ski erg") to them. Update the multiplier table in `docs/coaching/methodology.md`. Flag the multipliers as provisional in code comments and docs.

**HX2 — Profile, goal, race results, analysis**
- `hyrox:` optional section on `AthleteProfile` (backward compatible): division, format (singles/doubles/relay), sex category, archetype, equipment access (sled+turf, ski, row, wall-ball target height, sandbag, kettlebells, treadmill), station benchmarks (1k ski, 1k row, 100 WB, 50 m push/pull with surface note, 200 m farmers, 100 m lunges), optional PFT time.
- Goal type `hyrox` (race date, target time, division) in both `GoalType` enums; `resilio goal set --type hyrox …`. Goal validation: check target-time run pace (§5.2) against VDOT T-pace × 0.80–0.88 (§5.2, rule H13) and report the gap.
- Race result import: `resilio hyrox result add --file result.json` (8 runs, 8 stations, Roxzone, venue, date). **Manual/athlete-provided only — no scraping of results.hyrox.com or third-party sites** (HYROX sent cease-and-desist letters in Oct 2026).
- Pure analysis functions + CLI: limiter index, run decay %, Roxzone share, compromised-run penalty, station-vs-elite gaps (§5.3, §6 derived metrics). Sled times only compared within the same athlete and surface (rule H20).

**HX3 — Prescription + validation**
- `HyroxSession` schema in week plans (like `StrengthSession`): kind (brick, half_sim, full_sim, station_capacity, sled_intervals, erg_threshold, technique), ordered blocks (run segment with pace target from VDOT or the goal bracket / station with load from the division table, distance or reps, target RPE), rest, notes. `MasterPlan.hyrox_blocks` aligned with running phases (§9).
- `validate_hyrox_week(...)` wired into `resilio plan validate-week`, implementing §10 placement rules and H7–H11, H15, H17, H19, H25: ≤ 3 HYROX-specific sessions/week, no heavy lunges/≥75 wall balls within 48 h before a key run, sled-only sessions not treated as heavy leg days, ≥ 6 h same-day separation, ≤ 1 full sim per block and ≥ 14 days before the race, taper volume −40–60 % in the last 1–2 weeks, equipment check (never prescribe a station the athlete cannot do: use the substitutes in §8). Errors vs warnings like the lifting validator.
- Load estimation for planned HYROX sessions so `target_systemic_load_au` is never 0 for a HYROX athlete.
- Calendar event descriptions list the blocks (`1 km @ 4:50 → 25 m sled push 152 kg → …`).
- Adherence: `resilio hyrox adherence --week N` matches synced activities to planned HYROX sessions (date ±1 day + type).

**HX4 — Skills + docs**
- `docs/coaching/hyrox_methodology.md` (operational distillation of the reference, like `lifting_methodology.md`) and `docs/training_books/hyrox_reference.md`.
- New references: `.claude/skills/macro-plan-create/references/hyrox_macro.md`, `.claude/skills/weekly-plan-generate/references/hyrox_weekly.md`; HYROX intake questions in `first-session`; HYROX section in `weekly-analysis` (run decay, station work vs plan). Mirror every change in `.agents/skills/`.
- `CLAUDE.md`: a "HYROX" section next to "Lifting (Hevy)" (data, planning, rules), the methodology resources list, and `docs/coaching/cli/` reference for the new commands.

**HX5 — End-to-end check**
- Fixture athlete (Men Open, race in 12 weeks, runner archetype, no sled access) → macro plan → week 1 JSON → `validate-week` passes → load is non-zero → calendar dry-run shows blocks. Integration test for this flow.

## Decisions to surface (put your reco on each)

1. **Goal model**: is the HYROX race the single dominant goal (running and lifting derived from it), or a secondary goal next to a running goal? (Project rule TR1: prescription derives from the dominant objective.)
2. **How station sessions are logged**: Strava activity + RPE only, or also pushed to/read from Hevy (Hevy supports distance/duration sets, so sleds and carries can be logged)?
3. **Strength program**: does HYROX change the lifting goal (e.g. `strength` or a new `hyrox_strength` goal with heavier compounds and strength-endurance), or keep `hypertrophy_athletic` and add HYROX strength-endurance inside HYROX sessions?
4. **Doubles/relay**: specify now or later?
5. **Station substitutes** when equipment is missing: fixed table in data, or coach judgment guided by the methodology doc?

## Constraints

- Never invent loads, paces or benchmarks: every number comes from `divisions.json`, `run_pace_by_finish.json`, VDOT tools, the athlete's tests, or the knowledge JSON.
- Keep existing behavior unchanged for athletes without a `hyrox` profile section (all current tests must still pass).
- Weekday numbering 0 = Monday; weeks run Monday–Sunday; use `resilio dates` tools, never compute dates by hand.
- No permanent deletion: move replaced files to `docs/archive/` with a dated suffix.
- Windows/PowerShell environment: use `;` not `&&` in shell commands.
- Athlete-facing text follows the CLAUDE.md "Analytical" style and never exposes CLI or skill names.

Start now with session 1: read the three source files, run the targeted greps, then write the spec and the plan. Stop after the plan.
