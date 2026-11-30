# HYROX app — design system

App: `apps/hyrox` (PWA, installed on the athlete's iPhone home screen; live at hyrox-theta.vercel.app).
Reference: a mockup of the Today screen (dark, race day). It is not in the repo; this document captures it.
Code: tokens in `apps/hyrox/src/styles/tokens.css`, components in `apps/hyrox/src/index.css` and
`apps/hyrox/src/components/ui.tsx`. Colours are defined in `tokens.css` and nowhere else.

## Principles

1. **Race day.** Dark only (no light mode). Condensed capitals with wide letter spacing for titles and
   labels, very large numbers.
2. **Sweaty hands, arm's length.** Big targets, big numbers, nothing to read twice. One control per set.
3. **Orange means "do this now".** Nothing else is orange.
4. **Works offline.** Fonts are self-hosted and precached by the service worker; no network font, icon or image.

## Colour

| Token | Value | Use |
|---|---|---|
| `--bg` | `#0A0A0B` | page, sticky top bar, status bar, html behind rubber-band scrolling |
| `--surface` | `#151517` | cards, open exercise, tabs, sheets |
| `--surface-2` | `#1E1E21` | inputs, idle timer button, coach note, minimised workout bar, rest overtime |
| `--line` | `#2A2A2E` | borders, empty progress track |
| `--text` | `#F5F5F2` | primary text and numbers |
| `--text-2` | `#8D8D93` | secondary text, labels, **done** items (6:1 on `--bg`) |
| `--accent` | `#FF6B1A` | **what to do now** (see below) — 6.9:1 on `--bg` |
| `--accent-ink` | `#0A0A0B` | text on orange (6.9:1; white would be 2.9:1) |
| `--accent-soft` | orange 12 % | wash behind the current set |
| `--danger` | `#FF453A` | undo and discard only |

**Orange only for:** the primary button (Start, Finish session), a running timer, the current set
(outline + its ▶), the rest bar while counting, progress bars, the bar before section titles, the Finish
button once every set is done, in-progress status pills, today's date in the plan.
**Done** = `--text-2` + ✓, never green. **Red** = Undo set / Discard only.

V1 names (`--card`, `--ink`, `--mute`, `--acc`, `--soft`, `--good`) are aliases of the tokens above so
the screens not redesigned yet pick up the palette. New code uses the new names.

## Type

| Role | Font | Size / weight | Notes |
|---|---|---|---|
| Display numbers (workout clock, rest countdown, countdown to race) | Barlow Condensed | 44–56 px / 700 | `tabular-nums` so timers don't jump |
| Set inputs, timer button, RPE | Barlow Condensed | 22–24 px / 700 | tabular |
| Screen title (`h1`) | Barlow Condensed | 34 px / 700 | uppercase, `.04em` |
| Section title (`h2`) | Barlow Condensed | 20 px / 700 | uppercase, `.12em`, 4 px orange bar on the left |
| Exercise title (open) | Barlow Condensed | 26 px / 700 | uppercase |
| Label (`.label`) | Barlow Condensed | 13 px / 600 | uppercase, `.12em`, `--text-2` |
| Body | Inter | 14–16 px / 400–600 | targets, notes, folded rows |

Fonts: `@fontsource/barlow-condensed` 600/700 and `@fontsource/inter` 400/500/600 (latin), bundled by Vite
and precached (`woff2` in the Workbox glob).

## Touch and layout

- Any control ≥ 44 px; primary buttons ≥ 56 px tall; the set timer button ≥ 64 px wide (84 px column), 56 px tall.
- Inputs ≥ 16 px font (iOS zooms into smaller ones); set inputs are 24 px.
- One column, max 560 px. 16 px side padding, or the safe-area inset if larger.
- Radius 14 px (cards), 10–12 px (controls).

## Home-screen app polish

- `viewport-fit=cover` + `env(safe-area-inset-*)` on the top bar, rest bar, tabs, sheets, minimised bar.
- `apple-mobile-web-app-status-bar-style: black`, `theme-color` and manifest colours `#0A0A0B`.
- `html` and `body` are `--bg` with `overscroll-behavior: none`: no white revealed by rubber-band scrolling.
- Screen Wake Lock while a log is open (full screen or minimised); re-requested when the app returns to
  the foreground; fails silently where unsupported.

## Components

| Component | Where | Spec |
|---|---|---|
| Section title | `h2` / `.sec` | orange left bar + caps label; progress on the right ("3 / 9 exercises") |
| Slim progress bar | `.wk-prog`, `.phase` | 3–4 px, `--line` track, orange fill |
| Primary button | `.btn` | orange, ≥ 56 px, Barlow caps |
| Quiet / danger button | `.quiet`, `.danger` | no border; grey / red text |
| Timer button | `TimerButton`, `.tbtn` | ▶ (+ planned time) → ■ running time → ✓ final time. Orange when it is the set to do now or running; grey when done. Pulses after rest runs out until tapped |
| Coach note | `CoachNote` | "COACH" label + first line; tap expands |
| Sheet | `Sheet` | bottom sheet, grab handle, caps title |
| Rest bar | `RestBar`, `.rest` | full width at the bottom: label + 46 px countdown, −15 / +15 / Skip. Runs out → short beep, flashes once, shows overtime on `--surface-2` |
| Minimised workout bar | `.wk-mini` | slim bar above the tabs: "WORKOUT IN PROGRESS", rest left (if resting), clock. Tap to return |

Motion respects `prefers-reduced-motion` (the pulse becomes a static outline, no flash, no open animation).

## In-workout log (built)

- **Workout mode.** A log fills the screen; the tab bar is hidden. ⌄ (top left) minimises a started
  workout: tabs come back, the session and its timers keep running, the minimised bar returns to it.
  For a preview, a finished or a missed log, ⌄ just closes.
- **Sticky top bar.** ⌄ · session name (caps label) over the big workout clock · Finish (orange once every set
  is done). A slim progress bar (sets done / sets) underneath. Below it: date, sync status, ✎ app note.
- **Sections** WARM-UP / WORKOUT / COOL-DOWN with the orange bar and "done / total exercises".
- **Exercises.** One open at a time: the current one (first exercise, in block order, with an unfinished
  set) unless another was tapped. Done exercises fold to one line ("Goblet Squat · 25 kg × 8, 8 ✓");
  upcoming ones show name + target. Tapping a folded one opens it and folds the previous one; finishing the
  current exercise opens the next. A newly added exercise opens.
- **Open exercise.** Name, target line (`2×6–8 @ 25 kg · +1 warm-up · RIR 1 · rest 2:00`), "Last: 20×8, 20×10
  (27 Nov)", coach note, set rows SET · KG · REPS · timer, + Set / − Set, ✕ remove.
- **Set rows.** Unchanged behaviour from V1: empty fields = planned values on stop; BW placeholder for
  bodyweight; tap a done time → "Undo this set?". The current set has an orange outline; done sets are grey.
- **Rest.** Starts when a set stops. When it runs out: beep, the bar flashes once, the next set's ▶ pulses
  until a timer is started.
- **HYROX.** Rounds are the sections, stations/runs the exercises, same timer button and undo
  ("Undo this?"). Runs show metres only; stations kg · reps · m.
- **Finish sheet.** RPE 1–10 (two rows of five), notes, flag for the coach, Finish session / Save changes,
  Keep going, Discard log (red, with confirmation).

## Later sessions (not built yet)

**Today screen** (per the mockup):
- Header: race name + date. Big countdown, "DAYS TO RACE".
- Block name + "week X of N" + slim progress bar.
- Today's session card(s); two sessions on one day stack (run + gym). Coach note. Big **Start session** button.
- Tomorrow row.
- Stats row, left → right: run km this week (actual / planned) · sessions done / planned this week ·
  predicted average HYROX run pace (/km).
- No settings gear, no calendar icon.
- The pace prediction comes from the coach (V2: `resilio app push` adds it to `plan_meta`, from the
  VDOT/HYROX analysis). The app never computes it; it shows "—" until present.

**Plan, History and Progress** redesigns on the same tokens and components.
