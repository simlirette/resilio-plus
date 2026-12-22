# BASE: HYROX sessions in blocks (ENDUR format) — design

Date: 2026-12-22 · Status: approved in conversation (athlete) · Branch `feat/hyrox-endur-sessions`
Scope: `apps/hyrox` (BASE), `apps/hyrox/supabase/functions/_shared/watch.ts`, coach lift sync (volume).

## Why
The athlete wants every feature an ENDUR session needs. ENDUR sessions (70 workouts + 9 plans, 1,799 blocks, studied
locally) are lists of **blocks**: name, rounds (1-20), rest after each round (0-5 min), optional (warm-ups / cool-downs),
rarely EMOM / AMRAP. A block's exercises: amount in reps, seconds, metres, calories or max reps; sometimes one amount per
round ("21,15,9"); "each side"; own rest; a target note ("RPE 7", "@2k+10\"", "Pro weight"). Exercises mix stations,
strength, warm-up drills, stretches, cardio: all in the exercise bank.

## Decisions (athlete)
1. HYROX sessions become blocks (lifting unchanged). Coach-planned HYROX sessions are shown as blocks (derived).
2. Strength exercises inside a HYROX session count in weekly muscle volume: one round = one set; warm-up / mobility never;
   HYROX stations keep their current rule (no double count).
3. EMOM and AMRAP get full timers.
4. Features only: no ENDUR workouts imported.

## Model (additive; old logs and the watch keep working)
- `payload.blocks?: HyroxBlock[]` — `{ id, name, section: warmup|main|cooldown, rounds, rest_seconds, optional,
  type: normal|emom|amrap, interval_seconds?, cap_seconds?, amrap_rounds? }`.
- `HyroxItem` adds `block_id?`, `template_id?` (bank id), `unit?: reps|seconds|distance|calories|max`, `each_side?`,
  `calories?`, `ph.duration_seconds?`, `ph.calories?`; `segment_type` adds `"exercise"` (not a run, not a station).
  Items stay flattened per round (one copy per round, its own placeholder = per-round amounts).
- No `blocks` (old logs, coach plans, Part-4 plans) → `blocksOf()` derives Warm-up / Main (rounds = highest round) /
  Cool-down. Editing an own session first materialises the derived blocks.
- `target_text` holds the note; `rest_seconds` the exercise's own rest.

## App
- Builder (planning mode, saved sessions, LOG NOW HYROX): blocks fold to one line; one open block: name, rounds, rest,
  optional, type (+ interval / cap); its exercises (bank picker as lifting: done before, bank, custom), each with unit,
  amount or per-round amounts, kg, each side, note, own rest. "+ Add block" presets Warm-up / Main / Cool-down / Custom.
- Live: block by block, round by round; rest bar after each round (block rest) and after an exercise with its own rest;
  optional blocks can be skipped. Part B: countdown for timed targets, EMOM beeps per interval, AMRAP cap countdown
  with "+1 round" (saved as `amrap_rounds`).
- Station board and the watch read only `run` / `station` items: `exercise` items are skipped.

## Coach (Part C)
- `resilio lift sync`: a done HYROX app log's `exercise` items with a bank id of kind strength become exercises of a
  workout file (one done round = one set, reps / kg as logged), so `lift volume` counts them. Stations and runs are not
  exported (existing station rule stays). Warm-up / mobility kinds are never counted (bank kind).

## Failure modes
1. Old logs / watch break → additive fields, `blocksOf` derivation, tests on old payloads and on `resultsFromLog`.
2. Station work counted twice → only `exercise` items exported, test.
3. Crowded builder on the phone → folded blocks, one open; screenshots checked.

## Parts (one PR) — each checked on the iPhone
A model + builder + live by blocks · B timers (countdown, EMOM, AMRAP) · C coach volume + watch check.

## Lean rework (athlete review of Part A, 2026-12-22)
- Like the ENDUR screens: numbered block cards (name · Optional · minutes); one open, read-only
  ("10 rounds · No rest after each round ✎", exercise lines "Tempo Bike 90 s"); editing in two small sheets
  (block: name, rounds, rest after each round, optional, Normal / EMOM / AMRAP; exercise: REPS · TIME · DISTANCE · CAL ·
  MAX, amount or one per round, kg, note).
- No Warm-up / Main / Cool-down presets: "+ Add block" makes "Workout"; warm-up and cool-down are blocks marked optional.
- Removed from the UI: "each side" and an exercise's own rest (the block's rest after each round is the only rest).
