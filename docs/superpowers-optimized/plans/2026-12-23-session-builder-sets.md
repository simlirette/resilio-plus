# HYROX Session Builder (sets, ladder, four rests, drag) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-optimized:executing-plans (inline) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the HYROX builder (`BlockEditor.tsx`) with the Hevy-style builder of `docs/design/hyrox-ui/session-builder/` (sets on screen, rounds and rest wheels, four rests, reps ladder, hold-and-drag).
**Architecture:** Additive data model: items stay one flat list in walking order (block → round → exercise → set). New fields: `ex_id`, `set`, `ladder`, `load_unit: "none"`; `HyroxBlock.rest_between_exercises_seconds`, `rest_after_seconds`. All edits are pure functions in `lib/blocks.ts` (tested first), and the UI is split into small components.
**Tech Stack:** React 19 + TS + Vite PWA, vitest, Playwright on the local Supabase stack.
**Assumptions:**
- Branch `feat/session-builder-sets` is stacked on `feat/hyrox-endur-sessions` (bb0a68e, not merged yet), because the builder exists only there. It will NOT merge cleanly to main before that branch does.
- Coach sessions (no `ex_id`) keep today's rest logic and stored values exactly. The watch is untouched (`_shared/watch.ts` reads coach plans only).
- No stored amount changes unless the athlete edits it (migration only adds `ex_id` / `set`).

---

## File map

| File | Change |
|---|---|
| `apps/hyrox/src/lib/types.ts` | `HyroxItem.ex_id?`, `set?`, `ladder?`; `LoadUnit` adds `"none"`; `HyroxBlock.rest_between_exercises_seconds?`, `rest_after_seconds?` |
| `apps/hyrox/src/lib/blocks.ts` | migration, sets, ladder, rests, moves, minutes (below) |
| `apps/hyrox/src/lib/blocks.test.ts` | new tests first; old `setAmounts` / `amountsText` tests reworked |
| `apps/hyrox/src/components/workout/builder/` (new) | `BlockCard.tsx`, `ExerciseSets.tsx`, `WheelSheet.tsx` (rounds + rest), `ExerciseMenu.tsx`, `useHoldDrag.ts` |
| `apps/hyrox/src/components/workout/BlockEditor.tsx` | rewritten as the builder shell (title, summary, cards, rest-between-blocks pills, + ADD BLOCK, drag) |
| `apps/hyrox/src/components/workout/WorkoutScreen.tsx` | HYROX own planning: new top bar `Cancel · CREATE · HYROX / PLAN · <day> · SAVE` and editable title |
| `apps/hyrox/src/components/workout/HyroxWorkout.tsx` | live: `Set 2 / 3`, `restAfter` already used (new logic flows in) |
| `apps/hyrox/src/styles/workout.css` | new `.sb-*` classes, tokens only |
| `apps/hyrox/e2e/hyrox-blocks.spec.ts` | rewritten for the new builder |

## Task 1: Types + migration

- [ ] Test: `withBlocks` on an old own payload (blocks, no `ex_id`) sets `ex_id = "<block>:<k>"` (k = position in round 1, same k in every round) and `set = 1`; no amount, weight or rest changes; a payload already migrated is returned unchanged (same object).
- [ ] Test: a coach payload (`planned_session_id`, no blocks) read through `blocksOf` is unchanged (no `ex_id` written by reads).
- [ ] Implement: types; `withBlocks` fills `ex_id` / `set` where missing. `addBlockItem` gives a new exercise a fresh `ex_id` (`<block>:<n>` with n unused in the block) and `set: 1`, live adds too.
- [ ] Run `npx vitest run src/lib/blocks.test.ts`: pass.

## Task 2: Exercise grouping + sets

Helpers (internal): `exercisesOf(c, blockId)` → round-1 exercise list `{ ex_id, label, sets: HyroxItem[] }`; `rows`/`put` keep order block → round → exercise → set and renumber `round`, `segment_index`, `set`.

- [ ] Tests:
  - `addSet(l, block, ex, now)`: copies the exercise's last set (amounts, weight, rest) into every round, right after it; order stays walking order; `set` renumbered 1..n.
  - `removeSet(l, block, ex, k, now)`: removes set k in every round; never removes the last set (use remove exercise).
  - `setSetAmount(l, block, ex, k, v, now)`: writes set k's amount (unit field) in every round.
  - `setSetLoad(l, block, ex, k, v, now)`: weight in kg from the exercise's unit, every round.
  - `setRestBetweenSets(l, block, ex, s, now)`: same `rest_seconds` on every set of the exercise.
  - `updateBlockItem` / `removeBlockItem` take `ex_id` and act on all sets of all rounds (unit change still clears amounts).
- [ ] Implement, run tests: pass.

## Task 3: Reps ladder

- [ ] Tests:
  - `parseLadder("21-15-9")`, `"21,15,9"`, `"21 15 9"` → `[21,15,9]`; `""`, `"21-x"`, `"0-5"`, `"1.5"` → null; more than 20 numbers → null.
  - `setLadder(l, block, ex, [21,15,9], now)`: unit reps only (else unchanged); the exercise keeps 1 set per round; round r reps = value r; `block.rounds` = 3, adding rounds (copy of last round, other exercises keep their values) or dropping extra; `ladder: true` on all its items.
  - A second ladder in the same block is refused (unchanged log).
  - `clearLadder(l, block, ex, now)`: rounds kept, every round gets the first number, `ladder` removed.
  - `ladderOf(l, block)`: the ladder exercise id, or the "old per-round amounts" case: a reps exercise whose amounts differ by round reads as a ladder when the block has none (read only, nothing written until an edit).
- [ ] Implement, run tests: pass.

## Task 4: Rests, block minutes, session minutes, `"none"`

- [ ] `restAfter` tests, one per step for items with `ex_id`: no next → 0; next in another block → `rest_after_seconds ?? 0`; next round → `block.rest_seconds` (EMOM/AMRAP as today); next exercise same round → `rest_between_exercises_seconds ?? 0`; next set → `item.rest_seconds`. Plus a coach payload (no `ex_id`) giving exactly today's results (snapshot of current outputs before the change).
- [ ] `blockMinutes` counts every set's time and all rests inside the block (sets, exercises, rounds); EMOM / AMRAP unchanged; null when an item has no time.
- [ ] `sessionMinutes(l)`: sum of block minutes + rests between blocks (the last block's ignored); null when any block is null. (Screen: "5 blocks · about 44 min", or "5 blocks" when null.)
- [ ] `load_unit: "none"`: `weightBox` and `hasLoad` false even for a sled; `loadText` "".
- [ ] Implement, run tests: pass.

## Task 5: Moves

- [ ] Tests: `moveBlock(l, from, to, now)` reorders `payload.blocks` and the items follow, each exercise keeping its sets and per-round values; `moveExercise(l, block, from, to, now)` reorders inside every round, sets and ladder values kept, renumbered `segment_index` / `set`.
- [ ] Implement, run tests: pass. Remove `setAmounts` / `amountsText` / `amountLine` if no caller is left (their tests go with them).

## Task 6: UI parts (no screen wiring yet)

- [ ] `WheelSheet.tsx`: `RoundsWheel` (1–20, 44 px rows, 5 visible, scroll-snap, selected band, tap a row, CANCEL / DONE) and `RestWheel` (title + sub, quick picks `None 0:30 1:00 1:30 2:00 3:00`, minutes 0–10 and seconds 0–55 by 5). Both in `Sheet2`.
- [ ] `ExerciseSets.tsx`: name row (grip, name, ⋮ 36 px), "⏱ Rest between sets 0:30" pill when 2+ sets, column labels `SET | MEASURE ▾ | SECOND ▾` (native select laid over each, as `MeasureTitle`), set rows `30px 1fr 1fr` gap 8 (number tile, amount box, weight box or dashed "recorded live"), + SET, note line, ladder variant (`REPS LADDER ▾ | WEIGHT ▾`, 1.25fr / 1fr, Round tags).
  - Time typed and shown `m:ss`; distance takes `1.5km` (`parseAmount`); a box commits on blur / Enter.
- [ ] `ExerciseMenu.tsx`: title, sub `<block> · N rounds`; Reps ladder switch (reps only; disabled "This block already has a ladder"), Add a note, Rest between sets (not ladder), Replace exercise (`ExercisePicker`, sets kept when the unit fits), Remove from block, CLOSE.
- [ ] `BlockCard.tsx`: header (grip, number circle filled / outlined for optional, name, minutes, chevron, summary line with OPTIONAL pill), chips (`↻ N ROUNDS ▾` or dashed "set by the ladder", `NORMAL ▾` → today's block sheet without rounds and rest), REST line (Exercises, Rounds when 2+), exercises, + EXERCISE.
- [ ] CSS `.sb-*` in `workout.css`, tokens only, values from `mockups/Main.dc.html` (avoid the global `.live` and `.fixed` class names).

## Task 7: Builder shell + top bar

- [ ] `BlockEditor.tsx`: title input (Barlow 700 38, pencil, underline) committing `title`; "N blocks · about M min"; cards (several open); rest-between-blocks pill between cards; + ADD BLOCK.
- [ ] `WorkoutScreen.tsx`, HYROX own planning only (lifting keeps today's header): `Cancel` (outlined) · `CREATE · HYROX` (saved session) or `PLAN · <day>` · `SAVE` (accent).
  - **Save model (decision D1 below):** edits keep saving as you go (outbox, nothing lost if the phone kills the app). SAVE closes. Cancel restores the copy taken when the builder opened (one commit), after a confirm when something changed.
  - "Delete this plan / saved session" stays at the bottom.

## Task 8: Hold and drag

- [ ] `useHoldDrag.ts` from the lifting pattern (`LONG_PRESS_MS`, `pressMoved`): long press lifts; movement > 8 px first = scroll; edge auto-scroll; `navigator.vibrate?.(10)` on lift.
- [ ] Blocks: lift on the header; every block folds to its header while dragging (open state restored on drop); lifted card style (scale 1.03, rotate −1.5°, 1.5 px `--text` border, shadow); dashed `--text-3` drop gap; drop → `moveBlock`.
- [ ] Exercises: lift on the name row, within its block only; drop → `moveExercise`.

## Task 9: Live

- [ ] `HyroxWorkout.tsx`: `Set 2 / 3` on an item whose exercise has more than one set; rests come from the new `restAfter` (no other live change).

## Task 10: Verification

- [ ] Rewrite `e2e/hyrox-blocks.spec.ts`: build warm-up / main / cool-down with the new UI (rounds wheel, rest wheel, + SET, Wall Balls ladder 21-15-9 with 6 kg, Row 1000 m recorded live, drag a block), check DB rows (walking order, `ex_id`, `set`, ladder reps, rests) and the live screen (Set 1 / 2, rest after). Screenshots of the builder, wheels, menu, drag; compare to `screens/01–05`.
- [ ] `npx vitest run`, `npx tsc --noEmit`, `pnpm build`, e2e `hyrox-blocks` + `plan-ahead` (`-c e2e/playwright.config.ts`); the known main failures stay the only failures.
- [ ] Old own session and coach session open, run live and save with stored amounts unchanged (e2e fixture or unit test on a recorded payload).
- [ ] Code review (superpowers code-reviewer), then STOP for the athlete: commit / push / preview only when told.

## Decisions (athlete, 2026-12-23)

- **D1 Save model:** autosave as today; SAVE closes; Cancel (confirm when changed) restores the copy taken at open.
- **D2 Commits:** local commits on this branch after each green task; push only when told.
- **D3 Branch order:** one PR from this branch to main carrying the ENDUR blocks work and this builder; Part B (timers) and Part C (coach volume) after.
