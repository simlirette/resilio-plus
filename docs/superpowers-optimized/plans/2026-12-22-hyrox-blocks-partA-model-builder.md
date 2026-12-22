# HYROX blocks — Part A: model, builder, live by blocks — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-optimized:subagent-driven-development (recommended) or superpowers-optimized:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** HYROX sessions are lists of blocks (ENDUR format) that the athlete builds with bank exercises, units, per-round amounts, notes, and runs live block by block.
**Architecture:** Additive fields on the HYROX payload (`blocks`, item `block_id` / `template_id` / `unit` / `each_side` / `calories`, ph `duration_seconds` / `calories`, segment_type `exercise`). Items stay flattened (one copy per round). `blocksOf()` derives blocks for old payloads; own sessions materialise them on first edit (`withBlocks`). All editing is pure functions in `src/lib/blocks.ts` (unit-tested); the UI only calls them.
**Tech Stack:** React 19 + TS, vitest, Playwright.
**Assumptions:**
- Assumes coach-planned HYROX sessions are not edited in the builder (they keep their derived blocks) — will NOT restructure a coach session.
- Assumes per-round amounts live on each round's copy (`ph`) — will NOT keep a separate amounts array.
- Assumes block rest = rest after each round, also after the last round (ENDUR "rest X after each round") except the very last item of the session.
Spec: `docs/superpowers-optimized/specs/2026-12-22-hyrox-blocks-endur-format-design.md`.

### Task 1: model + derivation (`types.ts`, `src/lib/blocks.ts`)
- [ ] Types: `HyroxBlock`, `ItemUnit`, item / ph / payload additions (spec §Model).
- [ ] Tests first (`blocks.test.ts`): `blocksOf` on a coach-planned log (warm-up prep + 2 rounds + cool-down) → 3 blocks `warmup` / `main` (rounds 2) / `cooldown` with the right items; on a payload with `blocks` → those, items grouped by `block_id` and round; on an empty extra → []. `withBlocks` materialises: every item gets `block_id`, prep items keep section; idempotent.
- [ ] `itemUnit(x)`: explicit `unit`, else run / distance station / ph distance → distance, else reps (reuse `stationUnit` logic).
- [ ] Implement; vitest + tsc; commit.

### Task 2: editing (`blocks.ts`)
- [ ] Tests first: `addBlock(l, "warmup" | "main" | "cooldown" | "custom", id, now)` (warm-up: "Warm-up", optional, rounds 1, rest 0, inserted before main blocks; cool-down appended last; main: "Main", rounds 1); `updateBlock(l, id, { name, rest_seconds, optional, type, interval_seconds, cap_seconds })`; `setBlockRounds(l, id, n)` (copies round 1 items for new rounds, drops higher rounds, clamps 1..20, keeps per-round amounts of kept rounds); `removeBlock`; `addBlockItem(l, id, pick, bankKind, now)` (segment_type: run family → run, HYROX station names → station, else exercise; unit from `itemUnit`; added to every round); `updateBlockItem(l, id, k, patch)` (label / template / unit / each_side / target_text / rest_seconds on every round's copy of the k-th item); `setAmounts(l, id, k, values)` (one value → all rounds; a list → per round, last value repeats; written to the unit's ph field); `setItemKg(l, id, k, kg)`; `removeBlockItem`. `restAfter(l, i)` = item rest, or block rest when i ends its block's round (0 for the session's last item). `startPlanned` copies `duration_seconds` / `calories` targets into ph too.
- [ ] Implement; old `repeatRounds` / `addItem` callers move to blocks (keep the functions until no caller, then delete with their tests).
- [ ] vitest + tsc; commit.

### Task 3: builder UI (planning mode + saved sessions + live own sessions)
- [ ] `src/components/workout/BlockEditor.tsx`: blocks folded (name · rounds × · rest · OPTIONAL / EMOM / AMRAP tag); one open: name input, ROUNDS, REST (mm:ss), OPTIONAL toggle, TYPE (Normal / EMOM + interval / AMRAP + cap); exercise rows: name, unit select (REPS / TIME / METRES / CAL / MAX), AMOUNT (text "21,15,9" or one number; TIME as mm:ss), KG, EACH SIDE toggle, NOTE, own REST; "+ Add exercise" opens `ExercisePicker` (bank, done before, custom); "+ Add block" sheet with the 4 presets; remove block / exercise with ConfirmSheet.
- [ ] `HyroxWorkout` planning mode renders `BlockEditor` (replaces the Rounds input + station AddForm); live own sessions get "+ Add exercise" per block and "+ Add block".
- [ ] tsc, build, screenshots in e2e (Task 5); commit.

### Task 4: live by blocks
- [ ] `HyroxWorkout` live: sections = blocks (name, "round r / N", OPTIONAL tag + "Skip" for optional blocks = mark its items done with no time); StationCard columns by unit (REPS / METRES / CAL / TIME target / MAX); EACH SIDE and note shown; after an item: rest = `restAfter`. `itemSummary`, `itemPlanTarget`, `selfPreview`, `whereText`, FinishSheet / LoggedSession counts read blocks / units.
- [ ] Watch: `resultsFromLog` skips `segment_type: "exercise"` (test in a watch / stations test).
- [ ] vitest, tsc, build; commit.

### Task 5: e2e + preview
- [ ] `e2e/hyrox-blocks.spec.ts`: PLAN HYROX → add Warm-up block (Air Squats 20 s), Main block 3 rounds rest 1:30 (Row 1000 m note "@2k+10\"", Wall Balls "21,15,9" reps 6 kg), Cool-down → DONE → DB payload blocks / items; START → live: blocks, round 1 / 3, Wall Balls placeholder 21 in round 1 and 9 in round 3; skip the optional warm-up. Coach-planned HYROX session still works (workout.spec HYROX test).
- [ ] Full e2e = only the 5 known failures; push; preview env for the branch; iPhone STOP.
