# HYROX app: athlete notes of 2026-12-04 (replace + reorder)

Source: `app_feedback` row `523128c9-68e7-4011-beab-ffe5404f4859` (screen "Workout · Arms"), three ideas.
Chosen 2026-12-06: #1 replace, #2 reorder. #3 (live lock-screen timer) on hold. Status of every idea:
`docs/hyrox-app-feedback-status.md`.

Scope: lifting workouts only (HYROX rounds follow the plan's order). Only the log changes, never the plan.
No database change (both live in `session_logs.payload.exercises`). Watch contract untouched (strength
sessions send only id, date, title, kind to the watch).

## #1 Replace an exercise

- Open exercise card: a swap button in the header (right corner, next to ⓘ), 44 px, grey. Hidden when every
  set is done. Disabled-in-effect (not offered) while one of its set timers runs.
- Tap → sheet "Replace exercise": name field with the same suggestions as "+ Add exercise", CANCEL / REPLACE.
- `replaceExercise(log, ei, title, last, now)` (pure, `lib/logs.ts`):
  - New exercise: same section, same number of sets as the not-done sets, planned reps / time kept (`ph.reps`,
    `ph.duration_seconds`, set type), kg placeholder = the new exercise's last weight (0.5 kg), else BW.
    `target` keeps the plan's rep range / RIR / rest but drops the load and the coach's exercise-specific note.
    `replaces: { template_id, title }` names the planned exercise (so the coach can read the swap).
  - No set done: the new exercise takes its place.
  - Some sets done: the old exercise keeps its done sets only; the new one goes right below it.
- Logged session (08) shows "replaces <old title>" under the new exercise.

## #2 Reorder by long-press + drag

- Long-press (~450 ms, finger still) on an exercise row or the open card's title → drag mode: the open card folds to
  one line, the row follows the finger, a yellow line shows the drop place; it may land in any section (Warm-up,
  Workout, Cool-down, including an empty one). Release = drop. A move while pressing (scroll) cancels the press.
- Not offered while a set timer of the session runs (timer keys use the exercise index).
- `moveExercise(log, from, section, pos, now)` (pure): takes the exercise out, sets its section, inserts it at
  position `pos` inside that section, keeps the array in section order. Same position = no change.
- Drop place from the finger's y against the row midpoints (`dropTarget`, pure, tested).

## Tests

- vitest: `replaceExercise`, `moveExercise`, `dropTarget`, logview "replaces" line.
- e2e (`workout.spec.ts`, local stack): replace before / after a done set; drag an exercise into Cool-down.
- `pnpm typecheck`, `pnpm test`, `pnpm build`.

## Finish

Status list in docs, Vercel preview (staging login for checks, never the athlete's logs), PR to main,
session-log entry, STOP for the phone test.
