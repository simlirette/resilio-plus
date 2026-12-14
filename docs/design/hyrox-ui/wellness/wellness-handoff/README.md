# Wellness tab — design handoff (slice 2b)

**For:** Claude Code, working in `apps/hyrox`
**Date:** 2026-12-11
**Builds on:** `2026-12-07-polar-wellness-sync-design.md` (slice 1) and
`2026-12-07-app-wellness-cloud-design.md` (2a: tables, Edge Function `wellness`, `_shared/wellness.ts`).
2a is in the repo; this slice adds the app screens only.
**Design source:** the claude.ai design canvas "HYROX app · Wellness page". The screens are in
`screens/`, and their source, with every exact value inline, is in `mockups/`.

## How to use this folder

- `screens/*.png`: what to build. They were rendered without the real fonts, so the headings look
  wider and some tile labels wrap. In the app, Barlow Condensed is narrower: the labels fit on one line.
- `mockups/*.dc.html`: design-canvas files. Read them **for values only** (sizes, spacing, copy).
  `{{…}}`, `<sc-for>`, `<sc-if>` and the `DCLogic` class are canvas syntax: do not port them. Build
  normal React screens with the app's existing CSS patterns.
- Mockup numbers are sample data. Real values come from `wellness_days`.

## Decisions for Simon before starting

1. **"Normal" for fields other than HRV.** 2a only defines HRV normal (`hrvNormal`: median of the
   28 nights before the day, shown once 7 exist). The mockup also shows a normal for sleeping HR,
   resting HR, sleep and breathing.
   **Default if not told otherwise:** add `normalOf(days, field, onDay)` in `_shared/wellness.ts`, using
   the same rule, and keep `hrvNormal` as a wrapper so its tests still pass. Alternative: drop the
   "Normal …" lines on those tiles.
2. **Today's "Last night" card.** **Default: keep it.** Tapping it switches to the Wellness tab.
3. **"Open Polar Flow" button** (edge state 1). Check whether Polar Flow has a URL scheme that opens it from
   the installed web app on iOS. If none works, show the text only, with no button.

## Scope

1. A 5th tab, **Wellness**, after Progress.
2. A Wellness screen (`screens/01`).
3. An HRV detail page opened from the HRV ring (`screens/03`).
4. A "Last night" card on Today (`screens/02`).
5. The edge states (`screens/04`).
6. Data loading and a refresh call.

**Not in this slice:** a readiness or recovery score (slice 3), new colours beyond the two tokens
below, green or red for wellness, any client write to wellness tables (RLS is select-only), and the
Python coach.

## Code changes

### Tab
- `App.tsx`: `type View` gains `"wellness"`, and `TABS` gains `{ v: "wellness", label: "Wellness", icon: "pulse" }`
  as the last entry. `go()` already resets pages: add the new detail-page state there too.
- `components/Icon.tsx`: add `pulse` to `IconName` and to `STROKE`, as
  `{ d: ["M3 12h4l2-5 4 10 2-5h6"], w: 2, join: true }`.
- `nav.tabs2` uses `grid-auto-flow: column`, so a 5th button needs **no CSS change**. Keep the real tab
  bar's styles: the mockup's tab bar background is only approximate.

### New files
- `src/screens/Wellness.tsx`: the tab screen, using `.scr` as the page wrapper.
- `src/screens/HrvDetail.tsx`: a full page over the tabs, using the `.det` / `.det-top` / `.det-back`
  pattern (like `SessionDetail`). The back label is "Wellness".
- `src/components/LastNightCard.tsx`: the Today card.
- `src/lib/wellnessview.ts`: **pure** view helpers, unit-tested with vitest (list below).
- `src/styles/wellness.css`: imported in `index.css`. It uses tokens only.
- Wellness data: the 3 reads plus the refresh call, in `AppState` or in a small hook, matching how
  the app already loads data.

### Tokens
Colours are defined only in `styles/tokens.css`. The mockup hexes map to these tokens:

| Mockup hex | Token |
|---|---|
| `#0A0A0B` | `--bg` |
| `#151517` | `--surface` |
| `#1E1E21` | `--surface-2` |
| `#2A2A2E` | `--line` |
| `#3A3A3F` | `--line-strong` |
| `#F5F5F2` | `--text` |
| `#C9C9CD` | `--text-2` |
| `#8D8D93` | `--text-3` |
| `#6E6E74` | `--text-4` |
| `#FFD60A` | `--accent` (only on the "Open Polar Flow" button and the active tab) |
| `#B4B4BA` | **new** `--stage-rem` (REM in the sleep bar) |
| `#55555B` | **new** `--chart-bar` (HRV bars except the latest) |

Fonts: `--font-display` (Barlow Condensed 600/700) for labels, numbers and titles, and
`--font-body` (Inter) for text. Numbers are tabular.

## Data

- **Read** (supabase client, RLS: own rows):
  - `wellness_days` for the last **120 days**: the 90-night chart plus 28 earlier nights for the normal;
  - `wellness_sync_state`: one row per source.
  - Types `DayRow`, `StateRow`, `FIELDS` and `hrvNormal` come from
    `../../supabase/functions/_shared/wellness` (the same import path the tests use).
- **Refresh:** when the Wellness tab opens (and when the app comes back to the foreground on it),
  call `supabase.functions.invoke("wellness", { body: {} })`, then re-read. The function throttles
  to 15 minutes itself, so don't add a client throttle. A failed call is not an error screen: show the
  stored data and the sync state.
- **Missing = missing.** A field with no key shows "—" or is hidden as described below. Never 0, and
  never averaged in.
- Day keys are the provider wake-up dates (`day`). "Today" is the local date, from `todayIso()` in
  `lib/dates`.

## `lib/wellnessview.ts` (pure, tested)

- `fmtDur(secs)` → `"7h 04m"`, or `"18m"` under an hour.
- `ringFraction(hrv, normal)` → `clamp(hrv / (1.25 * normal), 0, 1)`. The normal always sits at 80%
  of the ring. The same rule applies to the hero ring and the week strip. With no normal yet
  (state `building`), the fraction is `null` and only the track is drawn.
- `deltaText(delta, unit)` → `"5 ms above your normal"` / `"3 ms below your normal"`, or `"At your normal"`
  when |delta| < 1.
- `sourceLabel(field, source)`: one constant map:
  - `polar` → `POLAR`;
  - `intervals` + `restingHR` or `vo2max` → `GARMIN`;
  - `intervals` + any other field → `POLAR · VIA INTERVALS` (his Intervals.icu sleep/HRV history is
    Polar Loop data; slice 1 spec).
- `RECHARGE_LABEL[1..6]`: Polar's Nightly Recharge status words (very poor … very good). **Verify the
  wording against the AccessLink docs.** The mockup shows 4 = "OK".
- `pageState(days, state, today, now)` → which edge states apply (rules below).
- `sparkPoints(days, field, end, n = 7)`: points with gaps where values are missing; the line breaks
  at a gap.

## Screen: Wellness tab (`screens/01`, `mockups/Main.dc.html`)

From top to bottom:

1. **Header.** `WELLNESS` (`.scr-title`) and, under it, `Wed 9 Dec · last night and today`. On the right,
   `Updated HH:MM`: the latest `last_success_at` across sources, in local time. If that isn't today,
   show the weekday.
2. **Week strip.** The 7 days ending today, in a 7-column grid. Each day shows its weekday letter, a
   34 px ring (r 14, stroke 4) filled to `ringFraction`, and the date number.
   - The selected day has a `--surface-2` fill, a `--line-strong` border and a `--text` ring; other
     days' rings are `--text-3`.
   - A day with no HRV has a dashed track (`3 4`) and no fill.
   - **Tapping a day selects it, and every card below shows that day.** The default is today. Each day
     is a real `<button>` with an `aria-label` like "Sun 6 Dec, HRV 51" or "Sat 5 Dec, no data".
3. **HRV hero** (a link to the HRV detail page). A `--surface` card with 20 px radius.
   - Title row: `LAST NIGHT` on the left; on the right, the night as `Tue 8 → Wed 9` (the day before →
     the selected day).
   - A 210 px gauge on a 270° arc (r 78, stroke 14, round caps, starting at 135°): the track is `--line`,
     the value arc is `--text`, and a 3 px `--text-3` tick marks the normal (80% along the arc).
   - In the centre, the value (Barlow 64) and `MS · HRV`.
   - Under the gauge, `deltaText` (16/600), then
     `Normal 58 ms · median of your last N nights with HRV` (13, `--text-3`).
   - If HRV is missing for the selected day, see edge states 1 and 2.
4. **Tiles**, in a 2×2 grid with a 10 px gap:
   - `SLEEPING HR` (`avgSleepingHR`, bpm);
   - `RESTING HR` (`restingHR`, bpm);
   - `BREATHING` (`breathingRate`, /min, one decimal);
   - `VO2MAX` (`vo2max`, ml/kg/min).

   Each tile has a label, a source tag (`sourceLabel`, bordered, 10 px), the value (Barlow 34), its unit,
   a 7-day sparkline (`--text-2`, 2 px) and a footer: `Normal X · N below/above` (decision 1), or
   `steady` when within 1. VO2max's footer is `Garmin estimate · ±N in 4 wk` (change vs 28 days earlier).
   A tile whose value is missing shows "—" in `--text-3`. If a value was rejected, the footer gives the
   reason (edge state 4).
5. **Sleep card.** `SLEEP` + tag, then the total (`sleepSecs`, Barlow 40) and `Normal 7h 21m` on the
   right.
   - A 14 px bar, 2 px gaps, weighted by `deepSecs`, `remSecs`, `lightSecs`, `interruptionSecs` in that
     order. Colours: `--text`, `--stage-rem`, `--text-4`, `--line-strong`.
   - A 2×2 legend with durations: Deep, REM, Light, Woken.
   - If no stage values exist, hide the bar and legend and show only the total. If `sleepSecs` is missing
     too, hide the card.
6. **Polar's scores.** Outlined, not filled. Title `POLAR'S SCORES`, then
   `Polar's own calculation, not a measurement.` Rows: `Sleep score 79 / 100`,
   `Nightly Recharge OK · 4 of 6` and `ANS charge +3.1 on −10…+10` (signed, one decimal). Hide a row
   whose value is missing, and hide the box if all three are. Night 1 of the probe had no ANS charge or
   recharge status.
7. **Activity.** `ACTIVITY` + tag, then 3 columns: `Steps so far` (today's `steps`), `Steps yesterday`,
   `Active kcal yest.` (yesterday's `activeKcal`). Missing values show "—".
8. **Sources.** Above it, a 1 px `--line` divider. Title `SOURCES`, then:
   - `Polar Loop · AccessLink` with `synced HH:MM`;
   - `Garmin FR55 · via Intervals.icu` with `synced HH:MM`;
   - a final line: `No values ignored last night.`, or one line per rejected value:
     `Resting HR 123 from Garmin ignored: outside 30–100`.

Spacing: `.scr` gives 18 px side padding and a 14 px gap between blocks (the mockup uses 16; use the
app's 14). Cards use 16 px radius (the hero 20), a 1 px `--line` border and 12–16 px padding. Section
titles are Barlow 700 16 px with `.12em` tracking, and tile labels Barlow 700 13 px in `--text-3`.

## Page: HRV detail (`screens/03`, `mockups/Hrv.dc.html`)

- **Top bar:** `.det-top` with a back button `‹ Wellness`; on the right, `HEART RATE VARIABILITY` (`.det-kind`).
- **Headline:** `Last night · Wed 9 Dec`, then `63 ms` (Barlow 56). On the right, `+5` and `vs normal 58`.
- **Range:** a `.seg` with `14 NIGHTS` / `28 NIGHTS` / `90 NIGHTS`. The default is 28.
- **Chart:** 150 px tall, one bar per night with a 3 px gap and a 3 px top radius.
  - Bars are `--chart-bar`, and the selected night's bar is `--text`.
  - A night with no HRV is a hollow 7 px `--text-3` circle on the baseline.
  - The y-scale runs from `floor(min − 5)` to `ceil(max + 5)` of the shown values and the normal.
  - A dashed 1.5 px `--text-3` line marks the normal (the current `hrvNormal`, which stays the 28-night
    normal whatever the range).
  - Under the chart: the first and last dates, then the legend: `- - Normal 58 ms` and `○ No night recorded`.
    **Don't put a label on the line itself:** it collides with the latest bar.
- **Explainer card**, titled `WHAT "NORMAL" MEANS`:
  > The middle value of your last 28 nights that have an HRV reading. Nights with no reading are
  > skipped, never counted as zero. It shows once 7 nights exist.

  Then the line `N of 28 nights have a reading.`
- **Recent nights:** the last 6 days, newest first. Each row has the day (`WED 9`), the source label,
  the value (Barlow 22) and the delta vs normal. A missing night shows `NO NIGHT RECORDED` and `—`. Under
  the list: `Nights before 7 Dec are Polar Loop history, stored by Intervals.icu. From 7 Dec they come
  straight from Polar.`

## Today card (`screens/02`, `mockups/Today.dc.html`)

- Placement: right after the countdown, before today's session card.
- A `--surface` card, built as a `<button>` that switches to the Wellness tab with today selected.
- Title row: `LAST NIGHT`, and on the right `Wellness ›`.
- Three columns (1.25fr / 1fr / 1fr, separated by `--line`):
  - a 46 px mini gauge, with `63 ms` and `HRV · +5` beside it;
  - `7h 04` / `Sleep`;
  - `56` / `Sleeping HR`.
- When last night isn't in yet: the card shows `Last night not in yet`. When nothing at all has synced
  yet: hide the card.

## Edge states (`screens/04`, `mockups/States.dc.html`)

| # | When | What shows |
|---|---|---|
| 1 | Today has no `hrv` and no `sleepSecs`, and Polar's last attempt didn't fail | The hero shows a dashed empty ring, `Your Loop hasn't synced last night yet`, `Open Polar Flow so the Loop syncs, then come back here. Yesterday's values stay below.`, and the `OPEN POLAR FLOW` button (decision 3). The tiles show yesterday's values, labelled with the day. |
| 2 | `hrvNormal(...).state === "building"` | The hero shows the value without a normal: `Your normal shows after 7 nights.`, 7 segments (filled = nights), `3 of 7 nights`. The rings have no fill. |
| 3 | A source's `last_error` is set, or `last_success_at` is older than **36 h** | An outlined card at the top of the page: `Polar stopped answering`, `Polar's last update was 2 days ago. Reconnect Polar on the PC. Until then sleep and HRV come from Intervals.icu, which also receives your Loop data.` (adapt the wording for Intervals.icu), followed by the two source rows. **Never show the raw `last_error` text.** |
| 4 | `rejected[field]` exists for the selected day | The tile shows "—" and `Garmin sent 123 bpm. Ignored: outside 30–100.` (from `reason` / `BOUNDS`). It is also listed under Sources. |
| — | Partial wear day (first wear day) | `Loop worn from 18:05 only. Partial day.` **Not in this slice:** the app has no wear-time data yet (slice 3). Show steps as they are. |

## Accessibility

- Every tappable element is a real `<button>` or link at least 44 px tall.
- Gauges and sparklines are `aria-hidden`. Their card carries the numbers in text or in an `aria-label`.
- Contrast: `--text-3` on `--surface` passes for small text. Don't use `--text-4` for text on these screens.

## Tests

- vitest for every helper in `wellnessview.ts`: missing stays missing, the ring fraction (including
  `building`), the source labels, the edge-state rules, the 36 h boundary, and the duration format.
- If `normalOf` is added (decision 1): port the `hrvNormal` cases to it, and keep `hrvNormal`'s
  existing tests green.
- Screen test (in `e2e/`, if that suite covers screens): switch to the Wellness tab, select a day,
  open the HRV detail, go back.

## Done when

- Five tabs show, Wellness is last, and Today is unchanged apart from the card.
- The screens match `screens/01–04` in layout and copy, with the app's tokens and fonts.
- No value shows as 0 when it is missing, and every value shows its source.
- `npm test` and `npm run build` pass (the build runs `tsc --noEmit`). `npm run e2e` passes too, if you add a screen test.

---

## Prompt to paste into Claude Code

```
Read docs/design/hyrox-ui/wellness/README.md and look at every image in
docs/design/hyrox-ui/wellness/screens/. Then read apps/hyrox/src/App.tsx,
src/screens/Today.tsx, src/screens/Progress.tsx, src/components/Icon.tsx,
src/styles/tokens.css, src/styles/screens.css and
supabase/functions/_shared/wellness.ts.

Decisions: [1: normalOf for all fields | drop the other normals]
           [2: keep | drop the Today card] [3: check the Polar Flow link]

Work on a new branch feat/wellness-tab. Plan first and show me the plan
before you write code. Build the Wellness tab as the README describes,
using the app's existing CSS patterns and tokens only. Write the vitest
tests for lib/wellnessview.ts first. Do not commit until I say so.
```
