# HYROX app — UI handoff (v2 design)

Approved by Simon-Olivier on 2026-11-30. Source canvas (private, claude.ai): https://claude.ai/artifact/NdbpMEmFCiJWX17WCVCJSv

The files in `screens/` ARE the spec. Rebuild `apps/hyrox` to match them as closely as the platform allows: same layout, sizes, colours, type, spacing, wording and icons. Do not restyle, simplify or "improve" anything; propose changes at a STOP instead. The previous redesign attempt was rejected: do not reuse it.

## How to read a `.dc.html` file

- Markup plus inline `style="…"` = the design. Read pixel values straight from the styles.
- `{{ name }}` = a value filled in by `renderVals()` in the `<script type="text/x-dc">` block at the bottom. That script holds the sample data and small state logic (which button is selected, which sheet is open). Read it to see what each hole shows.
- `<sc-for list="{{ items }}" as="x">` = a loop. `<sc-if value="{{ flag }}">` = show only when true.
- `data-props` on the script tag = design states (e.g. `state: set running | resting | ready`). Every listed state must exist in the real app.
- `<helmet>` = page-level CSS and the Google Fonts link. `support.js` belongs to the design tool: ignore it.
- `href="X.dc.html"` links between screens use the canvas names. Mapping: Main = 01, Today = 02, Plan = 03, Log = 04, Progress = 05, Finish = 06, Hyrox = 07, SessionLog = 08, Extra = 09, SignIn = 10, Exercise = 11, RunLog = 12, AppNote = 13, LiveBar = 14.
- Frame size is the iPhone viewport, 390 px wide. Tall frames (e.g. 1380 px) are scrolling screens shown in full.

## Design tokens

| Token | Value | Use |
|---|---|---|
| bg | `#0A0A0B` | app background (dark only, no light mode) |
| surface | `#151517` | cards, sheets, inputs on sheets |
| surface-2 | `#1E1E21` | note boxes, done set buttons, selected day |
| line | `#2A2A2E` | borders, dividers |
| line-strong | `#3A3A3F` | current card border, grey divider on Today, dashed borders |
| text | `#F5F5F2` | primary text |
| text-2 | `#C9C9CD` | secondary text |
| text-3 | `#8D8D93` | labels, meta, done items |
| text-4 | `#6E6E74` | placeholders, disabled |
| accent | `#FF6B1A` | ONLY "what to do now": primary button, current set outline, play/stop, rest bar, progress fill, section-title bar, today marker, live workout bar |
| on-accent | `#0A0A0B` | text and icons on orange |
| sheet scrim | `#050506` + dimmed content at ~22 % opacity | behind bottom sheets |

- Fonts: Barlow Condensed 600/700 for titles, labels, all numbers (labels uppercase, letter-spacing 0.12–0.14em); Inter 400/500/600 for body. Self-host both (the app must work offline). Numbers use `font-variant-numeric: tabular-nums`.
- Radii: 10 (inputs), 12 (rows, buttons), 14 (primary buttons), 16 (cards), 22 (sheet top).
- Touch: primary buttons 56–60 px tall; set and station timer buttons 52–60 px tall; everything else at least 44 px.
- Done is quiet grey, never green. Nothing is orange unless it is the next thing to tap or the current item.

## Icons (hand-drawn, copy the SVG paths exactly into one Icon component)

- Lifting = dumbbell (`M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12`).
- Running = side-view running shoe (three paths, see 03-plan or 12-logged-run).
- HYROX = the letter "H" in Barlow Condensed 700 (not an SVG).
- Tabs: house (Today), calendar (Plan), lines (Log), bars (Progress). Also ⓘ, ▶, ■, ⌄, chevrons: all inline stroke SVGs in the files.
- Wording: say "Lifting", never "Gym". The Log tab is the history list.

## Screens

| # | File | What it is | Behaviour to implement |
|---|---|---|---|
| 01 | `01-workout-lifting` | Lifting session in progress, full screen, no tab bar | Sticky top bar: ⌄ minimise, session name + workout clock, FINISH. Add a ✎ button next to FINISH (decided, not drawn) that opens 13. Sections WARM-UP / WORKOUT / COOL-DOWN with orange bar + count. Current exercise open, done ones folded to one line, upcoming as one-line previews. Coach note hidden behind an ⓘ button (orange dot = note exists), tap to expand. Sets grid SET · KG · REPS · TIME. TIME button: ▶ before the set, ■ only while running (no running time shown), final time only when done (no check mark). Tap a done time → "Undo this set?". Empty kg/reps on stop = planned values. Bodyweight = "BW" placeholder, saved as null. Rest bar (orange, bottom): countdown, −15, +15, SKIP. States: set running / resting / ready. |
| 07 | `07-workout-hyrox` | HYROX session in progress | Same shell as 01. Rounds are the sections; a finished round folds into one strip of station times. Station card: inputs KG + METRES (or REPS for rep stations) and the same timer button. Technique cue behind ⓘ. Rest bar names the next station. States: station running / resting / ready. |
| 06 | `06-finish-sheet` | Finish sheet | Duration, working sets, exercises done (x / y, skipped ones named in the subtitle), RPE 1–10 (selected = orange), notes for the coach, "Flag for the Sunday coach run" switch, KEEP GOING / SAVE SESSION. |
| 14 | `14-workout-minimised` | Live workout bar | While a session runs and the user minimises it, an orange bar sits above the tab bar on every tab: "WORKOUT IN PROGRESS", where they are, the clock, tap → back to the session. |
| 13 | `13-app-note-sheet` | ✎ note about the app | Shows which screen it was opened on; saves to `app_feedback`; never sent to the coach. |
| 02 | `02-today` | Today | Race name + date + target, big days-to-race number, grey divider, block + week + progress bar, today's card (stack several sessions if the day has several), START SESSION, Tomorrow row, stats: run km this week (actual / planned) · sessions done / planned · race run pace (/km, "—" until the coach provides it). No coach note on this card. While a session runs, START becomes RESUME with the clock, orange outline style (not drawn). |
| 03 | `03-plan` | Plan (replaces Google Calendar) | WEEK / MONTH switch. Week: 20-week block strip (phases, current week orange), week nav, day rows with sessions (icon, title, meta, KEY tag, done time). Month: month nav, Mon–Sun grid, session icons per day, today outlined orange, tap a day → its sessions below; weeks the coach hasn't generated say so. Tap any session → full-page detail: when, title, 3 stats, coach note, then exercises (lifting), structure (run) or rounds + stations (HYROX). Bottom: START SESSION for lifting/HYROX not done; for runs "Record it on your Forerunner. It turns done here when the run reaches Strava."; done → VIEW YOUR LOG. |
| 04 | `04-log` | Log (history) | Filters ALL / LIFTING / RUNS / HYROX, grouped by week with count + km, rows with day, icon, title, meta, first line of notes, "Hevy" tag for imported sessions. Lifting/HYROX row → 08, run row → 12. |
| 08 | `08-logged-session` | A logged lifting session | Kind + date + start–end time, title, 4 stats (duration, sets, volume in t, RPE), the user's notes verbatim, then every exercise: actual sets as plain text (no chip background, warm-ups prefixed "W"), planned target in grey on the right, skipped exercises marked. EDIT button. |
| 12 | `12-logged-run` | A run from Strava | "From Strava" tag, kind/date/time/surface, title, 4 stats, plan match (or "Not in the plan, counts as an extra run"), km splits with pace bar + avg/max HR, note for the coach. When matched to a planned run, show the planned pace and HR range against the actual in that same card position (not drawn). |
| 05 | `05-progress` | Progress | This-week cards (sessions dots, run km), run km per week bars (last ~11 weeks + this week's plan as a dashed orange bar), key lifts (best working set, change vs previous session; tap → 11), HYROX station tests (empty state until a test is logged). |
| 11 | `11-exercise-history` | One lift over time | Last / best / next planned, line chart of the best set per session (sessions evenly spaced, gaps labelled), recent sessions list. |
| 09 | `09-extra-session-sheet` | "+ Log an extra session" | Choose LIFTING or HYROX (selected = orange border), note that extra runs come from Strava, CANCEL / START. |
| 10 | `10-sign-in` | Sign in | Email + password + SIGN IN. AUTH CHANGE: switch Supabase auth from email code to email + password, keep sign-ups disabled, walk the user through setting his password once. The code email template is no longer needed. |

## Data notes

- Sample values in the files are real (plan week 1, the 30 Nov Legs + abs log, Hevy history, Strava runs) except the HYROX round times and workout clocks, which are illustrative. The app must bind live data everywhere.
- Needs data that may not exist yet: weekly actual run km and run splits (Strava, phase V3), race run pace (coach, `plan_meta`), lift best-set history and deltas (from `session_logs` + imported Hevy), volume per session.
- Missing data shows "—" or an empty state as drawn. Never invent numbers.

## Out of scope

- No behaviour changes beyond what this file lists (logging rules, sync and offline stay as in V1).
- No light mode, no settings screen.
