# HYROX app: status of the athlete's app notes

The ✎ "Note about the app" sheet writes to `public.app_feedback` (text, screen, created_at). That table has no
status column, so the status of every note lives here. Read the notes with `pnpm --filter @resilio/hyrox feedback`
(read-only; from a worktree set `HYROX_SECRETS_FILE` to the main checkout's config file). Never edit or delete rows.

One row can hold several ideas: they are numbered `#1`, `#2`… in the order written.

| Note id | Date | Screen | Idea | Status | Why / where |
|---|---|---|---|---|---|
| `523128c9-68e7-4011-beab-ffe5404f4859` #1 | 2026-12-04 | Workout · Arms | "Replace" button in the right corner of an exercise | **Applied** (branch `feat/hyrox-app-feedback`, 2026-12-06) | ⇄ next to ⓘ on the open lifting card. Done sets stay with the old exercise, the new one goes right below for the rest (none done: it takes the place). Same sets and planned reps, kg from the new exercise's history (else BW). `replaces` on the log names the planned one; the logged session shows "Replaces …". Plan: `docs/plans/2026-12-06-hyrox-app-feedback.md`. |
| `523128c9-…` #2 | 2026-12-04 | Workout · Arms | Drag and drop to reorder exercises, also between Warm-up / Workout / Cool-down | **Applied** (same branch) | Long press anywhere on the row (or the open card's name), then drag (athlete chose long press over a ≡ grip). Lifting only; HYROX rounds keep the plan's order. Not offered while a set timer runs. |
| `523128c9-…` #3 | 2026-12-04 | Workout · Arms | Live notification widget for timers (like iOS timers) | **Deferred** (athlete: on hold, 2026-12-06) | A lock-screen / Dynamic Island live countdown is an iOS Live Activity, which only a native iPhone app can show. A web app can at most send a plain "rest is over" notification, sent by a server at the right second (no ticking countdown); that is a large job. Revisit if the athlete asks again or a native app is considered. |

## Follow-ups (coach side, not done)

- `resilio lift adherence` matches planned and done exercises by template id, so a replaced exercise still
  counts as skipped. The app now stores `replaces: {template_id, title}` on the new exercise; the coach can
  read it to count the swap.
