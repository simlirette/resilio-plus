# Today, scores and Profile: design handoff

**For:** Claude Code, in the `resilio-plus` repo
**Date:** 2026-12-27. Replaces the 2026-12-24 version of this folder.
**Replaces in the app:** the Wellness tab, the HRV page, Today's "Last night" card and the Settings page
**Design source:** the claude.ai canvas "HYROX app · Today and scores"
**Written against:** `main` at `96cf996`

## Goal

The app shows answers, not measurements. Today answers "can I train, and what do I do?" with three circles and one sentence.
Profile holds what the coach needs to know about the athlete, and the connections to apps and devices.

## Phases: one at a time

| Phase | File | Branch | Touches |
|---|---|---|---|
| 1 | `phase-1-today.md` | `feat/today-scores` | App only |
| 2 | `phase-2-profile.md` | `feat/profile` | App, database, coach |
| 3 | `phase-3-fitness.md` | `feat/fitness-score` | App, database, coach |
| 4 | `phase-4-connections.md` | `feat/connections` | App, database, server, Simon's keys |

Read this file and the file of the phase you are building. Merge a phase, and test it on the phone, before starting the next.
Phases 1 to 3 need no new key and no change to a connection. Phase 4 waits until Simon is back at his computer.

## How to use the pictures

- `screens/*.png`: what to build, rendered with the real fonts.
- `mockups/*.dc.html`: read them **for values only** (sizes, spacing, copy). Build normal React screens with the app's existing
  CSS patterns and tokens. Do not port the canvas syntax.
- Numbers in the pictures are sample data and do not all follow the formulas. The formulas win.

| Screens | Phase |
|---|---|
| `01-today`, `02-recovery`, `03-sleep` | 1 |
| `05-profile`, `06-training-week`, `07-body-weight`, `08-injuries`, `09-polar` | 2 |
| `04-fitness` | 3 |
| `10-garmin`, and the buttons of `09-polar` | 4 |

## Decisions already made (do not reopen)

1. The Wellness tab is removed. Final tabs: Today, Plan, Log, Progress, Profile.
2. Three circles, in this order: Recovery, Sleep, Fitness.
3. Recovery = 45% HRV + 30% muscles + 25% sleeping heart rate. Sleep is not part of it.
4. Sleep = Polar's sleep score, unchanged.
5. Fitness = 65% endurance + 35% strength. HYROX station results may join endurance later, never strength.
6. Muscle fatigue is only estimated from logs. No daily check-in.
7. The readiness sentence only informs. It never changes, moves or hides a session: the coach owns the plan.
8. The goal is set with the coach. The app shows it and never edits it.
9. A Profile change counts from the next week the coach plans. It never changes a week that is already planned.
10. Race time uses the coach goal's distance; 10 km when there is no goal or the goal is HYROX.
11. Sources: Polar for sleep and recovery, Strava for finished runs, the watch app for HYROX sessions, Garmin for VO2max if its API
    returns it, Intervals.icu only to send planned runs to the watch.
12. The rings are `--text` (white). Yellow stays reserved for "what to do now".
13. A missing value is shown as missing. It is never 0 and never averaged in.

## Rules for every phase

- Plan first and show Simon the plan. Do not commit until he says so.
- **Ask Simon before running anything against the live database or deploying an Edge Function.**
- Never print, log or commit a token or a key.
- Plain words on screen. No jargon beyond "HRV" and "VO2max", and no medical claims.

## Prompt to start a phase

Change the number and the file name for the next phases.

```
Read docs/design/hyrox-ui/scores/README.md and
docs/design/hyrox-ui/scores/phase-1-today.md, and look at the images this
phase lists in docs/design/hyrox-ui/scores/screens/. Build phase 1 only,
on a new branch. Plan first and show me the plan before you write code.
Write the unit tests first. Do not commit until I say so.
```

## Not in this handoff

- Sending planned runs to the watch through Intervals.icu. It needs its own spec: the old code in `backend/` sends only a total time
  and a note, and runs need real steps. The Intervals.icu row stays hidden in Profile until that works.
- HYROX station results in the endurance part.
