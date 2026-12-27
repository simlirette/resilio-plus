# Phase 1: Today, Recovery, Sleep

Branch `feat/today-scores`. App only: no migration, no Edge Function, no coach change, no new key.

`screens/01-today.png` shows the final app. **In this phase there is no Profile tab yet:** ship four tabs and keep the
settings button on Today. Phase 2 adds the tab and removes the button.

## Pure module

New file `supabase/functions/_shared/scores.ts`: pure, no Deno or Supabase imports, same style as `wellness.ts`.
All weights, tables and thresholds below live in it as named constants, with `SCORES_VERSION = 1`.

`interp(value, points)` is linear between points and clamped at both ends (same behaviour as `_interpolate`
in `resilio/dashboard/scores.py`). Round only the final score, never the parts.

### Recovery

"Normal" is the existing `normalOf` (median of the 28 days before, ready from 7 values).

| Part | Weight | Input | Points (input → score) |
|---|---|---|---|
| HRV | 0.45 | % change vs normal | −25 → 0, −10 → 34, 0 → 67, +10 → 100 |
| Sleeping HR (`avgSleepingHR`) | 0.25 | bpm difference vs normal | −3 → 100, 0 → 67, +3 → 34, +8 → 0 |
| Muscles | 0.30 | see below | see below |

The HRV and heart rate points are the ones already used by the PC dashboard.

- HRV or sleeping HR missing for the day → **no Recovery score** (`null`). Do not re-weight the other parts.
- Normal still building (fewer than 7 nights) → no score, with the text `Your score shows after 7 nights. 3 of 7 so far.`

### Muscles

Score for a day = state at **06:00 local on that day**, so it stays the same all day. Today's session counts tomorrow.

1. Take logs that are `done` and not deleted, from the 7 days before. Time = `ended_at`, or noon on `date` when missing.
2. Turn each log into hard sets per landmark group (`quads, hamstrings, glutes, calves, chest, back, shoulders, biceps, triceps`):
   - **Lifting:** each done working set (`type !== "warmup"`, section not warmup/cooldown) = 1 for the primary muscle,
     0.5 for each other muscle. Muscles come from `exercise_bank`; map them to groups with the same table as
     `HEVY_TO_GROUP` in `resilio/core/lifting/catalog.py`.
   - **HYROX exercises in blocks:** the same rule. Warm-up and cool-down blocks never count.
   - **HYROX stations:** 1 set per done station item, with the muscles of `resilio/core/hyrox/station_muscles.json`
     (primary 1, secondary 0.5; ignore `grip` and `core`).
   - **Runs**, and run items inside HYROX sessions: km × 0.5 added to each of `quads, hamstrings, glutes, calves`.
     Use km × 0.75 when the run was hard (`rpe >= 7` or `feel === "hard"`).
3. Fade each contribution by half every 24 h: `sets × 0.5 ^ (hours / 24)`. Sum per group.
4. Group freshness = `interp(sum, 0 → 100, 3 → 80, 6 → 50, 12 → 0)`.
5. Three areas, each taking its **lowest** group:
   Legs (quads, hamstrings, glutes, calves), Push (chest, shoulders, triceps), Pull (back, biceps).
6. Muscles part = 0.5 × Legs + 0.25 × Push + 0.25 × Pull.

Area labels: 70+ `Fresh`, 40–69 `A bit tired`, below 40 `Tired`.
Overall label: 80+ `Fresh`, 60–79 `Mostly fresh`, 40–59 `A bit tired`, below 40 `Tired`.

No logs in the last 7 days → 100. Exercises with no muscle in the bank are skipped and counted; when there are any,
the window adds `2 exercises not counted`.

The set equivalents, the fading and the freshness points are first guesses, not published values. Mark them
`PROVISIONAL` in the code: they get tuned after a few weeks of use.

### Labels and sentences

Recovery headline: 80+ `Well recovered`, 67–79 `Recovered`, 34–66 `Partly recovered`, below 34 `Not recovered`.
Sleep headline: 80+ `Good night`, 60–79 `OK night`, below 60 `Poor night`.

Readiness (Today), first match wins:

| Condition | Title |
|---|---|
| Recovery is `null` | `No data last night` |
| Recovery < 34 | `Rest or keep it very easy` |
| Recovery ≥ 67, Sleep ≥ 60 or missing, Legs ≥ 40 | `Ready to train hard` |
| Recovery ≥ 67, Legs < 40 | `Ready, but your legs are tired` |
| otherwise | `Go easy today` |

The second line names at most two reasons, the ones furthest from normal, in plain words:
`Well recovered, and you slept longer than usual.` · `Your HRV is lower than normal.` · `Your legs are still tired.`
With no data: `Go by how you feel.` While normal is building, use the "7 nights" text above.

No medical wording and no jargon beyond "HRV".

## Today screen (`screens/01-today.png`)

Top to bottom:

1. Header: name, then one line `WEEK 4 OF 5 · ENDS 3 JAN`, then the progress bar. Keep `SyncBadge` and, in this phase only, the settings button.
   With a race goal, keep the existing name, date and days-to-race block.
2. Notice card (`planNotice`), only when it applies. **Fix:** "This week isn't planned yet" is hidden when today has at least
   one session. "Your plan has ended" and "Your plan ends today" always show.
3. Scores card: three rings, then the readiness title and line.
4. Today's session card(s) and START, unchanged.
5. Tomorrow row, unchanged.
6. `+ New session`, unchanged.
7. One row: `Run this week  0 / 13 km`. "Sessions done" is removed. With a race goal, keep `Race run pace` as a second row.

A missing score shows `—` in the middle, the empty ring track, and still opens its window. In phase 1 Fitness is always `—`.

## Windows

One shared component, `ScoreSheet`: a sheet over a dark scrim, 24 px top corners, X on the left, title in the centre.
It scrolls when the content is taller than the screen. It closes with X, a tap on the scrim, Escape, and the phone's back gesture if
the app already supports it for other pages. `role="dialog"`, `aria-modal`, focus moves in and returns to the ring on close.

**Recovery** (`screens/02-recovery.png`): score and headline, one sentence, 14-day line with the usual range, the three parts.
- Usual range = 25th to 75th percentile of the Recovery scores in the 28 days before; hidden with fewer than 7.
- Days without a score leave a gap with a small dotted circle. The line never crosses a gap.
- HRV and heart rate wording: `Above normal` / `Below normal` beyond ±5% (HRV) or ±2 bpm (heart rate), otherwise `Normal`.

**Sleep** (`screens/03-sleep.png`): score, one sentence comparing with normal, 7 nights with the normal line, stages with their
plain meaning, and the Polar line. Missing nights show the short dashed box and are named in the caption.

If Polar has an error or its last success is over 36 h old (`sourceHealth`), both windows show one line at the top:
`Polar's last update was 2 days ago.` Never show the raw error.

## Removed

- `screens/Wellness.tsx`, `screens/HrvDetail.tsx`, `components/LastNightCard.tsx`, the `wellness` tab, and the parts of
  `WellnessGraphics.tsx`, `wellnessview.ts` and `wellness.css` that nothing uses afterwards. Remove their tests too.
- Breathing, ANS charge, Nightly Recharge, steps, active calories and resting HR are no longer shown. **Keep fetching and storing
  them**: the tables, the Edge Function and `resilio wellness sync` do not change in this phase.

## Tests

Unit tests (vitest) for every function in `scores.ts`. Write them first. These cases must pass:

| Case | Expected |
|---|---|
| HRV 81, normal 63 | HRV part 100 |
| Sleeping HR 57, normal 62 | heart rate part 100 |
| Legs 40, Push 80, Pull 80 | muscles 60, label `Mostly fresh` |
| The three rows above | Recovery **88** |
| HRV missing | Recovery `null`, title `No data last night` |
| 10 quad sets, finished 24 h before 06:00 | quads freshness 60 |

Also cover: gaps in both charts, normal still building, no logs, deleted logs, a session logged today not changing today's
score, stale Polar data, and the plan notice with and without a session today.

Playwright: open and close Recovery and Sleep from Today, check four tabs, check nothing overflows at 375 and 390 px.

## Done when

- Today, Recovery and Sleep match `screens/01–03` in layout and copy (except the tab bar and settings button, see above).
- No missing value shows as 0.
- `npm test`, `npm run build` and the e2e suite pass.
- `CLAUDE.md` (HYROX app section) describes the new page and no longer mentions the Wellness tab.
