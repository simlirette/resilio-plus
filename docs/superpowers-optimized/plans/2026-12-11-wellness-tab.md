# Wellness tab (slice 2b) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-optimized:subagent-driven-development (recommended) or superpowers-optimized:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A 5th app tab, Wellness (last night + today from `wellness_days`), an HRV detail page and a "Last night" card on Today, as in the design handoff.

**Architecture:** Read-only screens on top of 2a. One hook (`useWellness`) in `Shell` reads `wellness_days` (120 days) and `wellness_sync_state`, calls the `wellness` Edge Function on app open, on return to the foreground and on opening the tab, then re-reads; the last read is cached in localStorage for offline use. Every rule (rings, normals, edge states, labels) is a pure function in `src/lib/wellnessview.ts`, tested with vitest; components only lay out.

**Tech Stack:** React 19 + TypeScript, Vite, Supabase JS, vitest, Playwright (local Supabase stack).

**Design source:** `docs/design/hyrox-ui/wellness/wellness-handoff/README.md` (+ `screens/01-04`, values in `mockups/*.dc.html`). This plan follows it, with the changes listed in "Decisions and deltas".

**Assumptions:**
- `wellness_days.vals/src/rejected` have the 2a shape (`DayRow` in `_shared/wellness.ts`) — will NOT work if the table changes.
- RLS select-own lets the signed-in client read both tables with no athlete filter — will NOT work for a multi-athlete login (not a goal).
- The `wellness` function accepts a user JWT with an empty body and throttles itself (2a) — a failed call is ignored and the stored data shows.
- Day keys are Polar wake-up dates; "today" = local `todayIso()`; last night = row `day === today`.

---

## Decisions and deltas (vs the handoff)

Handoff decisions, defaults taken:
1. **`normalOf(days, field, onDay)`** added to `_shared/wellness.ts`, same rule as `hrvNormal`; `hrvNormal` becomes a wrapper (its tests stay).
2. **Today card kept.** Tap → Wellness tab, today selected.
3. **No "OPEN POLAR FLOW" button.** No documented URL scheme opens Polar Flow from a web app on iOS. Edge state 1 shows the text only. (Can be added later if `polarflow://` is found to work on the phone.)

Deltas found in the review (handoff text is wrong or ambiguous; the code is the truth):
4. **"Normal" copy.** `hrvNormal` = median of the nights *with a reading in the 28 calendar days before* the day, not "the last 28 nights that have a reading". Copy changed:
   - hero: `Normal 58 ms · median of 26 nights in the last 28`;
   - explainer: `The middle value of the nights with an HRV reading in the 28 days before. Nights with no reading are skipped, never counted as zero. It shows once 7 nights exist.`
5. **Source label for Intervals steps/kcal and resting HR** (resting HR added at approval, 2026-12-14: it equals Polar's sleeping HR on every day Intervals has one; code blocks below still say GARMIN). Intervals.icu merges devices without provenance; for `steps`/`activeKcal` from `intervals` the tag is `VIA INTERVALS` (device unknown), not `POLAR · VIA INTERVALS`.
6. **Edge state 3 wording.** "Reconnect … on the PC" only when the error is a connection/token error (`reconnect|token rejected|isn't connected|not set up`). Other errors and staleness: `Polar hasn't answered since Mon 07:02. The app tries again at each sync.` The raw `last_error` is never shown.
7. **Today card placement:** after the block-progress bar (`.blockp`), before the session card (the real Today has the block bar under the countdown).
8. **HRV detail chart** ends at the selected day (so its bar is always shown). Bars are flex `<div>`s (no SVG stretching), gap 3 px for 14/28 nights and 1 px for 90.
9. **Offline:** the last successful read is kept in localStorage (`hyrox.wellness.v1`) and shown when offline.
10. **Empty state:** nothing synced at all → the Wellness tab shows `No wellness data yet.`, the Today card is hidden.
11. **Edge state 1 tiles:** per field, when today is selected and last night is missing, a tile falls back to yesterday's value and shows the day (`TUE 8`).
12. **Recharge labels** (Polar's scale, checked): 1 Very poor, 2 Poor, 3 Compromised, 4 OK, 5 Good, 6 Very good.
13. **Commits:** one commit per task on `feat/wellness-tab` (Resilio Sync reverts uncommitted files). Nothing is merged or pushed without the athlete's word.

Not in this slice (handoff): readiness score, wear time / partial-day line, green/red, any client write, the Python coach.

## File structure

| File | Role |
|---|---|
| `apps/hyrox/supabase/functions/_shared/wellness.ts` | + `FlatDay`, `Normal`, `normalOf`; `hrvNormal` wraps it |
| `apps/hyrox/src/lib/wellness.test.ts` | + `normalOf` tests |
| `apps/hyrox/src/lib/wellnessview.ts` | pure view rules (format, rings, labels, edge states, series) |
| `apps/hyrox/src/lib/wellnessview.test.ts` | its tests |
| `apps/hyrox/src/lib/wellnessdata.ts` | read the 2 tables, call the function, localStorage cache |
| `apps/hyrox/src/lib/wellnessdata.test.ts` | read/cache tests with a fake client |
| `apps/hyrox/src/state/useWellness.ts` | hook: cache → refresh on mount / visible / tab open |
| `apps/hyrox/src/components/WellnessGraphics.tsx` | `Gauge`, `Ring`, `Spark` (aria-hidden SVG) |
| `apps/hyrox/src/screens/Wellness.tsx` | the tab screen |
| `apps/hyrox/src/screens/HrvDetail.tsx` | HRV page over the tabs |
| `apps/hyrox/src/components/LastNightCard.tsx` | Today card |
| `apps/hyrox/src/styles/wellness.css` | styles (tokens only) |
| `apps/hyrox/src/styles/tokens.css` | + `--stage-rem`, `--chart-bar` |
| `apps/hyrox/src/index.css` | import `wellness.css` |
| `apps/hyrox/src/components/Icon.tsx` | + `pulse` |
| `apps/hyrox/src/App.tsx` | 5th tab, hook, selected day, HRV page |
| `apps/hyrox/src/screens/Today.tsx` | card slot |
| `apps/hyrox/e2e/wellness.spec.ts` | tab → day → HRV → back; Today card |
| `CLAUDE.md` | app section: one line on the Wellness tab |

Waves: **W1** Task 1 ∥ Task 3 · **W2** Task 2 · **W3** Task 4 · **W4** Task 5 ∥ Task 6 · **W5** Task 7.

---

### Task 1: `normalOf` in the shared module

**Files:**
- Modify: `apps/hyrox/supabase/functions/_shared/wellness.ts` (the `HrvNormal`/`hrvNormal` block, ~line 177)
- Test: `apps/hyrox/src/lib/wellness.test.ts`

**Security flag:** none

**Does NOT cover:** values outside BOUNDS (already dropped by the resolver), weighting by recency.

- [x] **Step 1: Write failing tests** — append to `src/lib/wellness.test.ts` (add `normalOf` to its import from `../../supabase/functions/_shared/wellness`):

```ts
describe("normalOf", () => {
  const days = (field: string, vals: (number | null)[], end = "2026-12-09") =>
    vals.map((v, i) => {
      const d = new Date(Date.parse(`${end}T00:00:00Z`) - (vals.length - 1 - i) * 864e5).toISOString().slice(0, 10);
      return v == null ? { day: d } : { day: d, [field]: v };
    });

  it("is the median of the prior values of any field, today excluded", () => {
    const n = normalOf(days("restingHR", [50, 52, 54, 56, 58, 60, 62, 99]), "restingHR", "2026-12-09");
    expect(n).toEqual({ state: "ready", nights: 7, median: 56, today: 99, delta: 43 });
  });
  it("skips missing nights and stays building under 7", () => {
    const n = normalOf(days("breathingRate", [14, null, 14.2, 14.4, null, 14.1, 14.3, 14.0]), "breathingRate", "2026-12-09");
    expect(n).toEqual({ state: "building", nights: 5, need: 7, today: 14 });
  });
  it("only looks 28 calendar days back", () => {
    const old = { day: "2026-11-01", sleepSecs: 1 };
    const n = normalOf([old, ...days("sleepSecs", [25000, 25000, 25000, 25000, 25000, 25000, 25000, 26000])], "sleepSecs", "2026-12-09");
    expect(n.state === "ready" && n.median).toBe(25000);
  });
  it("hrvNormal is normalOf(hrv)", () => {
    const d = days("hrv", [50, 52, 54, 56, 58, 60, 62, 63]);
    expect(hrvNormal(d, "2026-12-09")).toEqual(normalOf(d, "hrv", "2026-12-09"));
  });
});
```

- [x] **Step 2: Run** `cd apps/hyrox && npx vitest run src/lib/wellness.test.ts` — Expected: FAIL, `normalOf` is not exported.

- [x] **Step 3: Implement** — replace the `HrvNormal` type and `hrvNormal` function with:

```ts
/** A day as a flat record: `{ day, hrv: 58, ... }` (missing fields absent). */
export type FlatDay = { day: string; [field: string]: unknown };

export type Normal =
  | { state: "building"; nights: number; need: number; today: number | null }
  | { state: "ready"; nights: number; median: number; today: number | null; delta: number | null };
export type HrvNormal = Normal;

/** `field` on `onDay` vs the median of its values in the `window` calendar days before; "ready" from `need`
 *  values. Missing days are skipped, never 0. Replaced by slice-3 baselines. */
export function normalOf(days: readonly FlatDay[], field: string, onDay: string, window = 28, need = 7): Normal {
  const start = new Date(Date.parse(`${onDay}T00:00:00Z`) - window * 864e5).toISOString().slice(0, 10);
  const prior = days.filter((d) => d.day >= start && d.day < onDay && isNum(d[field])).map((d) => d[field] as number).sort((a, b) => a - b);
  const t = days.find((d) => d.day === onDay)?.[field];
  const today = isNum(t) ? t : null;
  if (prior.length < need) return { state: "building", nights: prior.length, need, today };
  const mid = Math.floor(prior.length / 2);
  const median = prior.length % 2 ? prior[mid] : (prior[mid - 1] + prior[mid]) / 2;
  return { state: "ready", nights: prior.length, median, today, delta: today === null ? null : Math.round((today - median) * 10) / 10 };
}

/** Last night's HRV vs its normal (see normalOf). */
export function hrvNormal(days: readonly { day: string; hrv?: number | null }[], onDay: string, window = 28, need = 7): HrvNormal {
  return normalOf(days as readonly FlatDay[], "hrv", onDay, window, need);
}
```

- [x] **Step 4: Run** `npx vitest run src/lib/wellness.test.ts src/lib/wellness-run.test.ts` — Expected: PASS (old `hrvNormal` tests included). `npx tsc --noEmit` — Expected: no errors.

- [x] **Step 5: Commit**

```bash
git add apps/hyrox/supabase/functions/_shared/wellness.ts apps/hyrox/src/lib/wellness.test.ts
git commit -m "feat(wellness): normalOf for any field; hrvNormal wraps it"
```

---

### Task 2: `lib/wellnessview.ts` (pure view rules)

**Files:**
- Create: `apps/hyrox/src/lib/wellnessview.ts`
- Test: `apps/hyrox/src/lib/wellnessview.test.ts`

**Security flag:** none

**Does NOT cover:** wear time / partial days (slice 3); time zones other than the device's (times show in local time).

- [x] **Step 1: Write failing tests** — `src/lib/wellnessview.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { DayRow, StateRow } from "../../supabase/functions/_shared/wellness";
import {
  RECHARGE_LABEL, STALE_MS, deltaText, fmtDur, fmtDurShort, hrvBars, pageState, rejectionLines, ringFraction,
  signed, sourceHealth, sourceLabel, sparkPath, sparkPoints, tileRejection, timeLabel, vo2Footer, yRange, byDay, normalFooter,
} from "./wellnessview";

const row = (day: string, vals: Record<string, number>, extra: Partial<DayRow> = {}): DayRow => ({
  day, vals, src: Object.fromEntries(Object.keys(vals).map((k) => [k, "polar"])) as DayRow["src"], rejected: {},
  resolved_at: "2026-12-09T07:00:00Z", ...extra,
});
const st = (source: "polar" | "intervals", last_success_at: string | null, last_error: string | null = null): StateRow =>
  ({ source, last_attempt_at: last_success_at, last_success_at, last_error });

describe("format", () => {
  it("fmtDur", () => {
    expect(fmtDur(25440)).toBe("7h 04m");
    expect(fmtDur(1080)).toBe("18m");
    expect(fmtDur(undefined)).toBe("—");
    expect(fmtDurShort(25440)).toBe("7h 04");
    expect(fmtDurShort(1080)).toBe("18m");
  });
  it("signed uses a real minus", () => {
    expect(signed(3.1, 1)).toBe("+3.1");
    expect(signed(-7, 0)).toBe("−7");
    expect(signed(0, 0)).toBe("0");
  });
  it("deltaText", () => {
    expect(deltaText(5, "ms")).toBe("5 ms above your normal");
    expect(deltaText(-3.4, "ms")).toBe("3 ms below your normal");
    expect(deltaText(0.6, "ms")).toBe("At your normal");
  });
  it("recharge labels follow Polar's 6-step scale", () => {
    expect([1, 2, 3, 4, 5, 6].map((i) => RECHARGE_LABEL[i])).toEqual(["Very poor", "Poor", "Compromised", "OK", "Good", "Very good"]);
  });
  it("timeLabel: HH:MM today, weekday + time otherwise", () => {
    const t = new Date(2026, 11, 9, 7, 2).toISOString();
    expect(timeLabel(t, "2026-12-09")).toBe("07:02");
    expect(timeLabel(t, "2026-12-10")).toBe("Wed 07:02");
    expect(timeLabel(null, "2026-12-10")).toBe("never");
  });
});

describe("ringFraction", () => {
  it("puts the normal at 80%", () => expect(ringFraction(58, 58)).toBeCloseTo(0.8));
  it("clamps", () => { expect(ringFraction(200, 58)).toBe(1); expect(ringFraction(0, 58)).toBe(0); });
  it("is null without a value or a normal (building)", () => {
    expect(ringFraction(null, 58)).toBeNull();
    expect(ringFraction(60, null)).toBeNull();
  });
});

describe("sourceLabel", () => {
  it("maps provider + field to the device", () => {
    expect(sourceLabel("hrv", "polar")).toBe("POLAR");
    expect(sourceLabel("restingHR", "intervals")).toBe("GARMIN");
    expect(sourceLabel("vo2max", "intervals")).toBe("GARMIN");
    expect(sourceLabel("hrv", "intervals")).toBe("POLAR · VIA INTERVALS");
    expect(sourceLabel("steps", "intervals")).toBe("VIA INTERVALS");
    expect(sourceLabel("hrv", undefined)).toBeNull();
  });
});

describe("rejections", () => {
  const r = row("2026-12-09", {}, { rejected: { restingHR: [{ value: 123, source: "intervals", reason: "outside 30-100" }] } });
  it("tile text", () => expect(tileRejection("restingHR", r)).toBe("Garmin sent 123 bpm. Ignored: outside 30–100."));
  it("sources lines", () => expect(rejectionLines(r)).toEqual(["Resting HR 123 from Garmin ignored: outside 30–100"]));
  it("none", () => { expect(tileRejection("hrv", r)).toBeNull(); expect(rejectionLines(undefined)).toEqual([]); });
});

describe("series", () => {
  const idx = byDay([row("2026-12-07", { hrv: 50 }), row("2026-12-09", { hrv: 60 })]);
  it("sparkPoints keeps gaps", () => expect(sparkPoints(idx, "hrv", "2026-12-09", 3)).toEqual([50, null, 60]));
  it("sparkPath breaks the line at a gap", () => {
    expect(sparkPath([1, 2, null, 3, 4], 100, 20)).toBe("M0 20L25 13.33M75 6.67L100 0");
    expect(sparkPath([null, null], 100, 20)).toBe("");
    expect(sparkPath([5, 5], 100, 20)).toBe("M0 10L100 10");
  });
  it("hrvBars ends at the day, missing = null", () =>
    expect(hrvBars(idx, "2026-12-09", 3)).toEqual([{ day: "2026-12-07", hrv: 50 }, { day: "2026-12-08", hrv: null }, { day: "2026-12-09", hrv: 60 }]));
  it("yRange pads 5 and includes the normal", () => {
    expect(yRange([50, 60], 70)).toEqual([45, 75]);
    expect(yRange([], null)).toEqual([0, 100]);
  });
});

describe("footers", () => {
  it("normalFooter", () => {
    expect(normalFooter({ state: "ready", nights: 20, median: 58, today: 56, delta: -2 }, 0)).toBe("Normal 58 · 2 below");
    expect(normalFooter({ state: "ready", nights: 20, median: 14.3, today: 14.2, delta: -0.1 }, 1)).toBe("Normal 14.3 · steady");
    expect(normalFooter({ state: "ready", nights: 20, median: 14.3, today: null, delta: null }, 1)).toBe("Normal 14.3");
    expect(normalFooter({ state: "building", nights: 3, need: 7, today: 50 }, 0)).toBe("Normal after 7 nights");
  });
  it("vo2Footer compares with the value 28 days earlier", () => {
    const idx = byDay([row("2026-11-10", { vo2max: 51 }), row("2026-12-09", { vo2max: 52 })]);
    expect(vo2Footer(idx, "2026-12-09")).toBe("Garmin estimate · +1 in 4 wk");
    expect(vo2Footer(byDay([row("2026-12-09", { vo2max: 52 })]), "2026-12-09")).toBe("Garmin estimate");
  });
});

describe("sourceHealth / pageState", () => {
  const now = new Date("2026-12-09T08:00:00Z");
  it("36 h boundary: exactly 36 h is fine, more is stale", () => {
    expect(sourceHealth(st("polar", new Date(now.getTime() - STALE_MS).toISOString()), now).ok).toBe(true);
    expect(sourceHealth(st("polar", new Date(now.getTime() - STALE_MS - 1000).toISOString()), now).reason).toBe("stale");
  });
  it("an error fails; reconnect only for token/connection errors", () => {
    const e = sourceHealth(st("polar", now.toISOString(), "Polar token rejected: reconnect with `resilio polar auth url`"), now);
    expect([e.ok, e.reason, e.reconnect]).toEqual([false, "error", true]);
    expect(sourceHealth(st("polar", now.toISOString(), "provider returned 500"), now).reconnect).toBe(false);
  });
  const ok = [st("polar", "2026-12-09T07:00:00Z"), st("intervals", "2026-12-09T07:00:00Z")];
  const hist = Array.from({ length: 8 }, (_, i) => row(`2026-12-0${i + 1}`, { hrv: 50 + i, sleepSecs: 25000 }));
  it("last night missing when today has no hrv and no sleep and Polar did not fail", () => {
    expect(pageState(hist, ok, "2026-12-09", now).lastNightMissing).toBe(true);
    expect(pageState([...hist, row("2026-12-09", { hrv: 60 })], ok, "2026-12-09", now).lastNightMissing).toBe(false);
    const failing = [st("polar", "2026-12-09T07:00:00Z", "provider unreachable"), ok[1]];
    expect(pageState(hist, failing, "2026-12-09", now).lastNightMissing).toBe(false);
  });
  it("building under 7 nights; nothingSynced with no rows and no success", () => {
    expect(pageState(hist.slice(0, 3), ok, "2026-12-09", now).building).toBe(true);
    expect(pageState(hist, ok, "2026-12-09", now).building).toBe(false);
    expect(pageState([], [st("polar", null)], "2026-12-09", now).nothingSynced).toBe(true);
  });
  it("lists failing sources", () =>
    expect(pageState(hist, [st("polar", "2026-12-07T07:00:00Z"), ok[1]], "2026-12-09", now).failing.map((f) => f.source)).toEqual(["polar"]));
});
```

- [x] **Step 2: Run** `cd apps/hyrox && npx vitest run src/lib/wellnessview.test.ts` — Expected: FAIL, module not found.

- [x] **Step 3: Implement** — `src/lib/wellnessview.ts`:

```ts
// Wellness screens' rules (docs/design/hyrox-ui/wellness/wellness-handoff/README.md). Pure: no React, no I/O.
// Missing stays missing: a field with no value is null here and "—" on screen, never 0.
import { normalOf, type DayRow, type FlatDay, type Normal, type Source, type StateRow } from "../../supabase/functions/_shared/wellness";
import { addDays, parseIso, toIso } from "./dates";

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = (n: number) => String(n).padStart(2, "0");
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export const STALE_MS = 36 * 3600e3;
export const RECHARGE_LABEL: Record<number, string> = { 1: "Very poor", 2: "Poor", 3: "Compromised", 4: "OK", 5: "Good", 6: "Very good" };
export const FIELD_LABEL: Record<string, string> = {
  hrv: "HRV", avgSleepingHR: "Sleeping HR", restingHR: "Resting HR", sleepSecs: "Sleep", lightSecs: "Light sleep",
  deepSecs: "Deep sleep", remSecs: "REM sleep", interruptionSecs: "Woken", sleepScore: "Sleep score", breathingRate: "Breathing",
  ansCharge: "ANS charge", rechargeStatus: "Nightly Recharge", steps: "Steps", activeKcal: "Active kcal", vo2max: "VO2max",
};
export const UNIT: Record<string, string> = {
  hrv: "ms", avgSleepingHR: "bpm", restingHR: "bpm", breathingRate: "/min", vo2max: "ml/kg/min", steps: "steps", activeKcal: "kcal",
};
const GARMIN_FIELDS = new Set(["restingHR", "vo2max"]);
const DEVICE_UNKNOWN = new Set(["steps", "activeKcal"]);

// ---------------------------------------------------------------- format

export function fmtDur(secs: number | null | undefined): string {
  if (!isNum(secs)) return "—";
  const m = Math.round(secs / 60), h = Math.floor(m / 60);
  return h ? `${h}h ${pad(m % 60)}m` : `${m}m`;
}
/** "7h 04" (Today card); under an hour stays "18m". */
export const fmtDurShort = (secs: number | null | undefined) => fmtDur(secs).replace(/^(\d+h \d\d)m$/, "$1");

/** "+3.1" / "−7" (U+2212) / "0". */
export function signed(n: number, dp: number): string {
  const s = Math.abs(n).toFixed(dp);
  if (Number(s) === 0) return (0).toFixed(dp);
  return `${n > 0 ? "+" : "−"}${s}`;
}

export function deltaText(delta: number, unit: string): string {
  const r = Math.round(Math.abs(delta));
  if (Math.abs(delta) < 1) return "At your normal";
  return `${r} ${unit} ${delta > 0 ? "above" : "below"} your normal`;
}

/** "07:02" when `iso` is on `today` (local), else "Wed 07:02"; "never" when null. */
export function timeLabel(iso: string | null | undefined, today: string): string {
  if (!iso) return "never";
  const d = new Date(iso), hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return toIso(d) === today ? hm : `${DOW[d.getDay()]} ${hm}`;
}

/** "Tue 8 → Wed 9" for the night ending on `day`. */
export function nightLabel(day: string): string {
  const a = parseIso(addDays(day, -1)), b = parseIso(day);
  return `${DOW[a.getDay()]} ${a.getDate()} → ${DOW[b.getDay()]} ${b.getDate()}`;
}
/** "WED 9" */
export const dayShortUpper = (day: string) => `${DOW[parseIso(day).getDay()].toUpperCase()} ${parseIso(day).getDate()}`;
export const weekdayLetter = (day: string) => DOW[parseIso(day).getDay()][0];

// ---------------------------------------------------------------- data shape

export const byDay = (rows: readonly DayRow[]) => new Map(rows.map((r) => [r.day, r]));
export const flat = (rows: readonly DayRow[]): FlatDay[] => rows.map((r) => ({ ...r.vals, day: r.day }));
export function val(idx: Map<string, DayRow>, day: string, field: string): number | null {
  const v = idx.get(day)?.vals[field];
  return isNum(v) ? v : null;
}

// ---------------------------------------------------------------- rings and labels

/** Normal sits at 80% of the ring. Null (track only) without a value or a normal. */
export function ringFraction(v: number | null | undefined, normal: number | null | undefined): number | null {
  if (!isNum(v) || !isNum(normal) || normal <= 0) return null;
  return Math.min(1, Math.max(0, v / (1.25 * normal)));
}

/** Device tag for a value. Intervals.icu sleep/HRV history is Polar Loop data (slice 1); its steps have no known device. */
export function sourceLabel(field: string, source: Source | undefined): string | null {
  if (!source) return null;
  if (source === "polar") return "POLAR";
  if (GARMIN_FIELDS.has(field)) return "GARMIN";
  return DEVICE_UNKNOWN.has(field) ? "VIA INTERVALS" : "POLAR · VIA INTERVALS";
}
const deviceName = (field: string, source: Source) =>
  source === "polar" ? "Polar" : GARMIN_FIELDS.has(field) ? "Garmin" : "Intervals.icu";
const prettyReason = (r: string) => r.replace(/(\d)-(\d|−)/g, "$1–$2");
const fmtValue = (v: unknown) => (typeof v === "number" ? String(v) : String(v ?? "?"));

/** "Garmin sent 123 bpm. Ignored: outside 30–100." for the field's latest rejection that day. */
export function tileRejection(field: string, row: DayRow | undefined): string | null {
  const list = row?.rejected?.[field];
  if (!list?.length) return null;
  const r = list[list.length - 1];
  const unit = UNIT[field] ? ` ${UNIT[field]}` : "";
  return `${deviceName(field, r.source)} sent ${fmtValue(r.value)}${unit}. Ignored: ${prettyReason(r.reason)}.`;
}

/** Sources block: one line per rejected value. */
export function rejectionLines(row: DayRow | undefined): string[] {
  if (!row?.rejected) return [];
  return Object.entries(row.rejected).flatMap(([field, list]) =>
    list.map((r) => `${FIELD_LABEL[field] ?? field} ${fmtValue(r.value)} from ${deviceName(field, r.source)} ignored: ${prettyReason(r.reason)}`));
}

// ---------------------------------------------------------------- footers

/** "Normal 58 · 2 below" / "Normal 14.3 · steady" / "Normal 14.3" / "Normal after 7 nights". */
export function normalFooter(n: Normal, dp: number): string {
  if (n.state === "building") return `Normal after ${n.need} nights`;
  const base = `Normal ${n.median.toFixed(dp)}`;
  if (n.delta === null) return base;
  if (Math.abs(n.delta) < 1) return `${base} · steady`;
  return `${base} · ${Number(Math.abs(n.delta).toFixed(dp))} ${n.delta > 0 ? "above" : "below"}`;
}

/** "Garmin estimate · +1 in 4 wk": vs the last value on or before 28 days earlier (up to 7 days before that). */
export function vo2Footer(idx: Map<string, DayRow>, day: string): string {
  const now = val(idx, day, "vo2max");
  let then: number | null = null;
  for (let i = 28; i <= 35 && then === null; i++) then = val(idx, addDays(day, -i), "vo2max");
  if (now === null || then === null) return "Garmin estimate";
  const d = Math.round(now - then);
  return `Garmin estimate · ${d === 0 ? "no change" : signed(d, 0)} in 4 wk`;
}

// ---------------------------------------------------------------- series

/** `n` values ending on `end`, null where missing. */
export function sparkPoints(idx: Map<string, DayRow>, field: string, end: string, n = 7): (number | null)[] {
  return Array.from({ length: n }, (_, i) => val(idx, addDays(end, i - n + 1), field));
}

/** SVG path over w×h; the line breaks at a gap; flat series sit mid-height. */
export function sparkPath(points: (number | null)[], w: number, h: number): string {
  const vs = points.filter(isNum);
  if (!vs.length) return "";
  const lo = Math.min(...vs), hi = Math.max(...vs);
  const step = points.length > 1 ? w / (points.length - 1) : 0;
  const y = (v: number) => (hi === lo ? h / 2 : h - ((v - lo) / (hi - lo)) * h);
  const r = (n: number) => String(Math.round(n * 100) / 100);
  let out = "", pen = false;
  points.forEach((v, i) => {
    if (!isNum(v)) { pen = false; return; }
    out += `${pen ? "L" : "M"}${r(i * step)} ${r(y(v))}`;
    pen = true;
  });
  return out;
}

export function hrvBars(idx: Map<string, DayRow>, end: string, n: number): { day: string; hrv: number | null }[] {
  return Array.from({ length: n }, (_, i) => { const day = addDays(end, i - n + 1); return { day, hrv: val(idx, day, "hrv") }; });
}

/** Chart y-range: floor(min − 5) … ceil(max + 5) of the values and the normal. */
export function yRange(values: number[], normal: number | null): [number, number] {
  const all = normal === null ? values : [...values, normal];
  if (!all.length) return [0, 100];
  return [Math.floor(Math.min(...all) - 5), Math.ceil(Math.max(...all) + 5)];
}

/** First day whose `field` came straight from Polar (for the "history via Intervals.icu" note). */
export function firstDirect(rows: readonly DayRow[], field: string): string | null {
  return rows.find((r) => r.src[field] === "polar")?.day ?? null;
}

// ---------------------------------------------------------------- edge states

export interface SourceHealth { source: Source; ok: boolean; reason: "error" | "stale" | null; reconnect: boolean; lastSuccess: string | null }

const RECONNECT_RE = /reconnect|token rejected|isn't connected|not set up/i;

/** Failing = an error on the last attempt, or no success for more than 36 h. The raw error is never shown. */
export function sourceHealth(s: StateRow, now: Date): SourceHealth {
  const err = !!s.last_error;
  const age = s.last_success_at ? now.getTime() - Date.parse(s.last_success_at) : Infinity;
  const stale = age > STALE_MS;
  return { source: s.source, ok: !err && !stale, reason: err ? "error" : stale ? "stale" : null,
    reconnect: err && RECONNECT_RE.test(s.last_error ?? ""), lastSuccess: s.last_success_at };
}

export interface PageState { lastNightMissing: boolean; building: boolean; failing: SourceHealth[]; nothingSynced: boolean }

export function pageState(rows: readonly DayRow[], states: readonly StateRow[], today: string, now: Date): PageState {
  const t = rows.find((r) => r.day === today)?.vals ?? {};
  const polarFailed = !!states.find((s) => s.source === "polar")?.last_error;
  return {
    lastNightMissing: !isNum(t.hrv) && !isNum(t.sleepSecs) && !polarFailed,
    building: normalOf(flat(rows), "hrv", today).state === "building",
    failing: states.map((s) => sourceHealth(s, now)).filter((h) => !h.ok),
    nothingSynced: rows.length === 0 && !states.some((s) => s.last_success_at),
  };
}

/** Latest success across sources (header "Updated HH:MM"). */
export const lastUpdate = (states: readonly StateRow[]) =>
  states.map((s) => s.last_success_at).filter((s): s is string => !!s).sort().at(-1) ?? null;
```

- [x] **Step 4: Run** `npx vitest run src/lib/wellnessview.test.ts` — Expected: PASS. `npx tsc --noEmit` — Expected: clean.

- [x] **Step 5: Commit**

```bash
git add apps/hyrox/src/lib/wellnessview.ts apps/hyrox/src/lib/wellnessview.test.ts
git commit -m "feat(app): wellness view rules (rings, normals, labels, edge states)"
```

---

### Task 3: data — read, refresh, cache, hook

**Files:**
- Create: `apps/hyrox/src/lib/wellnessdata.ts`, `apps/hyrox/src/lib/wellnessdata.test.ts`, `apps/hyrox/src/state/useWellness.ts`

**Security flag:** `security` (data access: client reads under RLS, calls the Edge Function with the user's JWT; no writes, no keys)

**Does NOT cover:** client throttling (the function throttles to 15 min), retries, a sign-out cache wipe (single-athlete app, no sign-out in the UI today).

- [x] **Step 1: Write failing tests** — `src/lib/wellnessdata.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CACHE_KEY, WINDOW_DAYS, loadCache, readWellness, refreshWellness, saveCache } from "./wellnessdata";

function fakeClient(days: unknown[], states: unknown[], err: unknown = null) {
  const calls: string[] = [];
  const q = (data: unknown[]) => {
    const b: any = { select: () => b, gte: (c: string, v: string) => { calls.push(`gte ${c} ${v}`); return b; },
      order: () => b, then: (ok: any) => Promise.resolve({ data, error: err }).then(ok) };
    return b;
  };
  return { calls, from: (t: string) => { calls.push(`from ${t}`); return q(t === "wellness_days" ? days : states); },
    functions: { invoke: vi.fn(async () => ({ data: null, error: new Error("boom") })) } } as any;
}

describe("wellnessdata", () => {
  beforeEach(() => localStorage.clear());
  it("reads 120 days and the sync state", async () => {
    const c = fakeClient([{ day: "2026-12-09", vals: { hrv: 60 }, src: {}, rejected: {}, resolved_at: "x" }], [{ source: "polar" }]);
    const w = await readWellness(c, "2026-12-09");
    expect(WINDOW_DAYS).toBe(120);
    expect(c.calls).toContain("gte day 2026-08-11");
    expect(w.days).toHaveLength(1);
    expect(w.states).toHaveLength(1);
  });
  it("throws on a read error (caller keeps the cache)", async () => {
    await expect(readWellness(fakeClient([], [], new Error("offline")), "2026-12-09")).rejects.toThrow("offline");
  });
  it("refresh never throws", async () => {
    const c = fakeClient([], []);
    await expect(refreshWellness(c)).resolves.toBeUndefined();
    expect(c.functions.invoke).toHaveBeenCalledWith("wellness", { body: {} });
  });
  it("cache round-trip; bad JSON = no cache", () => {
    saveCache({ days: [], states: [], readAt: "t" });
    expect(loadCache()).toEqual({ days: [], states: [], readAt: "t" });
    localStorage.setItem(CACHE_KEY, "{");
    expect(loadCache()).toBeNull();
  });
});
```

  If vitest's environment has no `localStorage` (check `vite.config`/`vitest` `environment`), add `// @vitest-environment jsdom` at the top of this file only if `jsdom` is already a devDependency; otherwise stub: `vi.stubGlobal("localStorage", new Map-backed object)` with `getItem/setItem/clear`.

- [x] **Step 2: Run** `npx vitest run src/lib/wellnessdata.test.ts` — Expected: FAIL, module not found.

- [x] **Step 3: Implement** — `src/lib/wellnessdata.ts`:

```ts
// Wellness reads for the app (2a tables, RLS select-own) and the refresh call. Read-only: the app never writes them.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DayRow, StateRow } from "../../supabase/functions/_shared/wellness";
import { addDays } from "./dates";

export interface WellnessData { days: DayRow[]; states: StateRow[]; readAt: string }
/** 90-night chart + the 28 nights before its first night for the normal. */
export const WINDOW_DAYS = 120;
export const CACHE_KEY = "hyrox.wellness.v1";

export async function readWellness(client: SupabaseClient, today: string): Promise<WellnessData> {
  const [d, s] = await Promise.all([
    client.from("wellness_days").select("day, vals, src, rejected, resolved_at").gte("day", addDays(today, -WINDOW_DAYS)).order("day"),
    client.from("wellness_sync_state").select("source, last_attempt_at, last_success_at, last_error"),
  ]);
  if (d.error) throw d.error;
  if (s.error) throw s.error;
  return { days: (d.data ?? []) as DayRow[], states: (s.data ?? []) as StateRow[], readAt: new Date().toISOString() };
}

/** Ask the function to fetch Polar + Intervals.icu (it throttles itself). A failure is not an error screen. */
export async function refreshWellness(client: SupabaseClient): Promise<void> {
  try { await client.functions.invoke("wellness", { body: {} }); } catch { /* offline: stored data shows */ }
}

export function loadCache(): WellnessData | null {
  try {
    const v = localStorage.getItem(CACHE_KEY);
    const w = v ? (JSON.parse(v) as WellnessData) : null;
    return w && Array.isArray(w.days) && Array.isArray(w.states) ? w : null;
  } catch { return null; }
}
export function saveCache(w: WellnessData): void {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(w)); } catch { /* private mode / quota: the cache is optional */ }
}
```

  `src/state/useWellness.ts`:

```ts
// Wellness data for Today's card and the Wellness tab: cache first, then refresh + re-read on mount,
// when the app comes back to the foreground, and when `refresh()` is called (opening the tab).
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { loadCache, readWellness, refreshWellness, saveCache, type WellnessData } from "../lib/wellnessdata";

export function useWellness(today: string) {
  const [data, setData] = useState<WellnessData | null>(loadCache);
  const busy = useRef(false);
  const sync = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await refreshWellness(supabase);
      const w = await readWellness(supabase, today);
      setData(w);
      saveCache(w);
    } catch { /* offline or read error: keep what we have */ } finally { busy.current = false; }
  }, [today]);
  useEffect(() => {
    void sync();
    const on = () => { if (document.visibilityState === "visible") void sync(); };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [sync]);
  return { data, refresh: sync };
}
```

- [x] **Step 4: Run** `npx vitest run src/lib/wellnessdata.test.ts` and `npx tsc --noEmit` — Expected: PASS, clean.

- [x] **Step 5: Commit**

```bash
git add apps/hyrox/src/lib/wellnessdata.ts apps/hyrox/src/lib/wellnessdata.test.ts apps/hyrox/src/state/useWellness.ts
git commit -m "feat(app): wellness reads, refresh call and offline cache"
```

---

### Task 4: tokens, icon, graphics, CSS, Wellness tab

**Files:**
- Modify: `apps/hyrox/src/styles/tokens.css`, `apps/hyrox/src/index.css`, `apps/hyrox/src/components/Icon.tsx`, `apps/hyrox/src/App.tsx`
- Create: `apps/hyrox/src/components/WellnessGraphics.tsx`, `apps/hyrox/src/styles/wellness.css`, `apps/hyrox/src/screens/Wellness.tsx`

**Security flag:** none

**Does NOT cover:** the HRV page (Task 5), the Today card (Task 6).

- [x] **Step 1: Tokens** — in `tokens.css`, after `--loss`:

```css
  /* Wellness only (slice 2b): REM in the sleep bar, HRV bars except the selected night. */
  --stage-rem: #B4B4BA;
  --chart-bar: #55555B;
```

  `index.css`: add `@import "./styles/wellness.css";` after the `history.css` import.

- [x] **Step 2: Icon** — `Icon.tsx`: add `| "pulse"` to `IconName` and to `STROKE`: `pulse: { d: ["M3 12h4l2-5 4 10 2-5h6"], w: 2, join: true },`.

- [x] **Step 3: Graphics** — `src/components/WellnessGraphics.tsx`:

```tsx
// Wellness gauges, day rings and sparklines. Decorative: the numbers are always in text next to them.
import { sparkPath } from "../lib/wellnessview";

/** 270° gauge from 135°. `frac` null = track only; `dashed` = no value at all (full dashed circle). */
export function Gauge({ size, r, stroke, frac, tick = false, dashed = false }: {
  size: number; r: number; stroke: number; frac: number | null; tick?: boolean; dashed?: boolean;
}) {
  const c = size / 2, C = 2 * Math.PI * r, arc = 0.75 * C;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="w-gauge">
      {dashed ? (
        <circle cx={c} cy={c} r={r} fill="none" stroke="var(--line-strong)" strokeWidth={stroke * 0.6} strokeDasharray="3 4" />
      ) : (
        <g transform={`rotate(135 ${c} ${c})`}>
          <circle cx={c} cy={c} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${arc} ${C}`} />
          {frac != null && frac > 0 && (
            <circle cx={c} cy={c} r={r} fill="none" stroke="var(--text)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${arc * frac} ${C}`} />
          )}
          {tick && (
            <line x1={c + r - stroke / 2 - 4} y1={c} x2={c + r + stroke / 2 + 4} y2={c} stroke="var(--text-3)" strokeWidth={3}
              strokeLinecap="round" transform={`rotate(${0.8 * 270} ${c} ${c})`} />
          )}
        </g>
      )}
    </svg>
  );
}

/** Week-strip ring: 34 px, r 14, stroke 4, fills clockwise from the top. */
export function Ring({ frac, selected, empty }: { frac: number | null; selected: boolean; empty: boolean }) {
  const C = 2 * Math.PI * 14;
  return (
    <svg width={34} height={34} viewBox="0 0 34 34" aria-hidden="true">
      <circle cx={17} cy={17} r={14} fill="none" stroke="var(--line-strong)" strokeWidth={4} strokeDasharray={empty ? "3 4" : undefined} />
      {frac != null && frac > 0 && (
        <circle cx={17} cy={17} r={14} fill="none" stroke={selected ? "var(--text)" : "var(--text-3)"} strokeWidth={4}
          strokeLinecap="round" strokeDasharray={`${C * frac} ${C}`} transform="rotate(-90 17 17)" />
      )}
    </svg>
  );
}

export function Spark({ points }: { points: (number | null)[] }) {
  const d = sparkPath(points, 100, 20);
  return (
    <svg className="w-spark" viewBox="-2 -2 104 24" preserveAspectRatio="none" aria-hidden="true">
      {d && <path d={d} fill="none" stroke="var(--text-2)" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />}
    </svg>
  );
}
```

- [x] **Step 4: CSS** — `src/styles/wellness.css` (tokens only; values from `mockups/Main.dc.html`, `Hrv.dc.html`, `Today.dc.html`, `States.dc.html`):

```css
/* Wellness tab, HRV page, Today card (docs/design/hyrox-ui/wellness/wellness-handoff). Tokens only. */
.w-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.w-sub { font-size: 14px; color: var(--text-3); margin-top: 2px; }
.w-upd { font-size: 12px; color: var(--text-3); padding-top: 10px; white-space: nowrap; }
.w-tt { font-family: var(--font-display); font-weight: 700; font-size: 16px; letter-spacing: .12em; text-transform: uppercase; color: var(--text); }
.w-lbl { font-family: var(--font-display); font-weight: 700; font-size: 13px; letter-spacing: .1em; text-transform: uppercase; color: var(--text-3); }
.w-num { font-family: var(--font-display); font-weight: 700; font-variant-numeric: tabular-nums; color: var(--text); line-height: 1; }
.w-mute { color: var(--text-3); font-size: 13px; }
.w-tag { font-family: var(--font-display); font-weight: 700; font-size: 10px; letter-spacing: .1em; color: var(--text-3);
  border: 1px solid var(--line-strong); border-radius: 5px; padding: 1px 5px; white-space: nowrap; }
.w-card { background: var(--surface); border: 1px solid var(--line); border-radius: 16px; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }
.w-card.out { background: none; }
.w-row { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }

/* week strip */
.w-week { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; }
.w-day { display: flex; flex-direction: column; align-items: center; gap: 4px; min-height: 76px; padding: 6px 0; border-radius: 12px;
  background: none; border: 1px solid transparent; color: var(--text-3); font-family: var(--font-display); font-weight: 700; font-size: 14px; }
.w-day[aria-pressed="true"] { background: var(--surface-2); border-color: var(--line-strong); color: var(--text); }
.w-day .n { font-size: 16px; color: var(--text); }

/* hero */
.w-hero { border-radius: 20px; padding: 16px; align-items: stretch; text-align: center; width: 100%; color: inherit; font: inherit; }
.w-gauge-wrap { position: relative; width: 210px; height: 210px; margin: 0 auto -18px; }
.w-gauge-c { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.w-gauge-c .w-num { font-size: 64px; }
.w-gauge-c .u { font-family: var(--font-display); font-weight: 700; font-size: 14px; letter-spacing: .12em; color: var(--text-2); }
.w-delta { font-size: 16px; font-weight: 600; color: var(--text); }
.w-build { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; }
.w-build span { height: 6px; border-radius: 3px; background: var(--line-strong); }
.w-build span.on { background: var(--text); }

/* tiles */
.w-tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.w-tile { padding: 12px 14px; gap: 6px; }
.w-tile .w-num { font-size: 34px; }
.w-tile .w-num.none { color: var(--text-3); }
.w-tile .u { font-size: 13px; color: var(--text-3); margin-left: 4px; }
.w-tile .foot { font-size: 12px; color: var(--text-3); }
.w-tile .on-day { font-family: var(--font-display); font-weight: 700; font-size: 11px; letter-spacing: .1em; color: var(--text-3); }
.w-spark { width: 100%; height: 24px; display: block; }

/* sleep */
.w-sleep-bar { display: flex; gap: 2px; height: 14px; border-radius: 7px; overflow: hidden; }
.w-sleep-bar span { display: block; height: 100%; }
.w-legend { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 16px; font-size: 14px; color: var(--text-2); }
.w-legend div { display: flex; align-items: center; gap: 8px; }
.w-legend i { width: 10px; height: 10px; border-radius: 2px; flex: none; }
.w-legend b { margin-left: auto; font-family: var(--font-display); font-weight: 700; color: var(--text); font-variant-numeric: tabular-nums; }

/* scores, activity, sources */
.w-score { display: flex; justify-content: space-between; align-items: baseline; padding: 8px 0; border-top: 1px solid var(--line); font-size: 15px; color: var(--text-2); }
.w-score:first-of-type { border-top: 0; }
.w-score .w-num { font-size: 20px; }
.w-score small { font-size: 12px; color: var(--text-3); margin-left: 4px; }
.w-act { display: grid; grid-template-columns: repeat(3, 1fr); }
.w-act > div { display: flex; flex-direction: column; gap: 4px; padding: 0 10px; border-left: 1px solid var(--line); }
.w-act > div:first-child { padding-left: 0; border-left: 0; }
.w-act .w-num { font-size: 24px; }
.w-act .w-num.none, .w-hero .w-num.none { color: var(--text-3); }
.w-src { border-top: 1px solid var(--line); padding-top: 14px; display: flex; flex-direction: column; gap: 6px; font-size: 14px; color: var(--text-2); }
.w-src .w-row span:last-child { color: var(--text-3); }
.w-alert { background: none; border: 1px solid var(--line-strong); }
.w-alert h2 { display: flex; align-items: center; gap: 8px; font-size: 16px; font-weight: 600; color: var(--text); }

/* HRV page */
.w-seg { display: grid; grid-template-columns: repeat(3, 1fr); }
.w-chart { position: relative; height: 150px; display: flex; align-items: flex-end; }
.w-chart .bar { flex: 1; background: var(--chart-bar); border-radius: 3px 3px 0 0; min-width: 0; }
.w-chart .bar.sel { background: var(--text); }
.w-chart .gap { flex: 1; display: flex; justify-content: center; align-items: flex-end; min-width: 0; }
.w-chart .gap i { width: 7px; height: 7px; border: 1.5px solid var(--text-3); border-radius: 50%; box-sizing: border-box; flex: none; }
.w-chart .norm { position: absolute; left: 0; right: 0; border-top: 1.5px dashed var(--text-3); pointer-events: none; }
.w-axis { display: flex; justify-content: space-between; font-size: 12px; color: var(--text-3); }
.w-nights { display: flex; flex-direction: column; }
.w-night { display: grid; grid-template-columns: 72px 1fr auto 40px; align-items: baseline; gap: 8px; padding: 12px 0; border-bottom: 1px solid var(--line); }
.w-night .d { font-family: var(--font-display); font-weight: 700; font-size: 18px; color: var(--text); }
.w-night .s { font-family: var(--font-display); font-weight: 700; font-size: 12px; letter-spacing: .1em; color: var(--text-3); }
.w-night .w-num { font-size: 22px; text-align: right; }
.w-night .dl { font-size: 12px; color: var(--text-3); text-align: right; }

/* Today card */
.w-ln { width: 100%; text-align: left; color: inherit; font: inherit; gap: 8px; }
.w-ln-cols { display: grid; grid-template-columns: 1.25fr 1fr 1fr; align-items: center; }
.w-ln-cols > div { display: flex; flex-direction: column; gap: 2px; padding: 0 12px; border-left: 1px solid var(--line); }
.w-ln-cols > div:first-child { flex-direction: row; align-items: center; gap: 8px; padding-left: 0; border-left: 0; }
.w-ln .w-num { font-size: 26px; }
.w-ln .k { font-size: 12px; color: var(--text-3); }
```

- [x] **Step 5: Wellness screen** — `src/screens/Wellness.tsx`:

```tsx
// Wellness tab (docs/design/hyrox-ui/wellness/wellness-handoff/screens/01 + 04). Read-only.
import { normalOf, type DayRow } from "../../supabase/functions/_shared/wellness";
import { Icon } from "../components/Icon";
import { Gauge, Ring, Spark } from "../components/WellnessGraphics";
import { addDays, dayLabel } from "../lib/dates";
import type { WellnessData } from "../lib/wellnessdata";
import {
  RECHARGE_LABEL, byDay, dayShortUpper, deltaText, flat, fmtDur, lastUpdate, nightLabel, normalFooter,
  pageState, rejectionLines, ringFraction, signed, sourceLabel, sparkPoints, tileRejection, timeLabel, val, vo2Footer, weekdayLetter,
  type SourceHealth,
} from "../lib/wellnessview";

const SOURCE_NAME = { polar: "Polar Loop · AccessLink", intervals: "Garmin FR55 · via Intervals.icu" } as const;
const PROVIDER = { polar: "Polar", intervals: "Intervals.icu" } as const;
const TILES: { field: string; label: string; unit: string; dp: number }[] = [
  { field: "avgSleepingHR", label: "Sleeping HR", unit: "bpm", dp: 0 },
  { field: "restingHR", label: "Resting HR", unit: "bpm", dp: 0 },
  { field: "breathingRate", label: "Breathing", unit: "/min", dp: 1 },
  { field: "vo2max", label: "VO2max", unit: "ml/kg/min", dp: 0 },
];

function Header({ today, upd }: { today: string; upd: string | null }) {
  return (
    <div className="w-head">
      <div><h1 className="scr-title">WELLNESS</h1><div className="w-sub">{dayLabel(today)} · last night and today</div></div>
      {upd && <span className="w-upd">Updated {upd}</span>}
    </div>
  );
}

function FailCard({ f, today, states }: { f: SourceHealth; today: string; states: WellnessData["states"] }) {
  const who = PROVIDER[f.source];
  const since = timeLabel(f.lastSuccess, today);
  const body = f.reconnect
    ? `${who}'s last update was ${since}. Reconnect ${who} on the PC.`
    : `${who} hasn't answered since ${since}. The app tries again at each sync.`;
  const fallback = f.source === "polar" ? " Until then sleep and HRV come from Intervals.icu, which also receives your Loop data." : "";
  return (
    <section className="w-card w-alert" aria-label={`${who} stopped answering`}>
      <h2><Icon name="info" size={20} />{who} stopped answering</h2>
      <p className="w-mute" style={{ fontSize: 14 }}>{body}{fallback}</p>
      <div className="w-src" style={{ paddingTop: 10 }}>
        {states.map((s) => <div className="w-row" key={s.source}><span>{SOURCE_NAME[s.source]}</span><span>{timeLabel(s.last_success_at, today)}</span></div>)}
      </div>
    </section>
  );
}

function Tile({ t, idx, day, fallback, all }: { t: (typeof TILES)[number]; idx: Map<string, DayRow>; day: string; fallback: string | null; all: ReturnType<typeof flat> }) {
  let on = day;
  let v = val(idx, day, t.field);
  if (v === null && fallback && val(idx, fallback, t.field) !== null) { on = fallback; v = val(idx, fallback, t.field); }
  const rej = v === null ? tileRejection(t.field, idx.get(day)) : null;
  const src = sourceLabel(t.field, idx.get(on)?.src[t.field]);
  const foot = rej ?? (t.field === "vo2max" ? vo2Footer(idx, on) : normalFooter(normalOf(all, t.field, on), t.dp));
  const text = v === null ? "—" : v.toFixed(t.dp);
  return (
    <section className="w-card w-tile" aria-label={`${t.label} ${v === null ? "no value" : `${text} ${t.unit}`}`}>
      <div className="w-row"><span className="w-lbl">{t.label}</span>{src && <span className="w-tag">{src}</span>}</div>
      {on !== day && <span className="on-day">{dayShortUpper(on)}</span>}
      <div><span className={`w-num${v === null ? " none" : ""}`}>{text}</span>{v !== null && <span className="u">{t.unit}</span>}</div>
      <Spark points={sparkPoints(idx, t.field, on)} />
      <span className="foot">{foot}</span>
    </section>
  );
}

export default function Wellness({ w, today, day, setDay, onHrv }: {
  w: WellnessData | null; today: string; day: string; setDay: (d: string) => void; onHrv: () => void;
}) {
  const ps = w ? pageState(w.days, w.states, today, new Date()) : null;
  const upd = w ? lastUpdate(w.states) : null;
  if (!w || !ps || ps.nothingSynced)
    return <div className="scr"><Header today={today} upd={null} /><div className="w-card">No wellness data yet. It arrives after the first Polar sync.</div></div>;

  const idx = byDay(w.days), all = flat(w.days), row = idx.get(day);
  const n = normalOf(all, "hrv", day);
  const hrv = val(idx, day, "hrv");
  const missingLastNight = day === today && ps.lastNightMissing;
  const fallback = missingLastNight ? addDays(today, -1) : null;
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const sleep = val(idx, day, "sleepSecs");
  const stages = (["deepSecs", "remSecs", "lightSecs", "interruptionSecs"] as const).map((f) => val(idx, day, f));
  const stageTotal = stages.reduce<number>((a, b) => a + (b ?? 0), 0);
  const sleepN = normalOf(all, "sleepSecs", day);
  const score = val(idx, day, "sleepScore"), rech = val(idx, day, "rechargeStatus"), ans = val(idx, day, "ansCharge");
  const yest = addDays(day, -1);
  const rejected = rejectionLines(row);

  return (
    <div className="scr">
      <Header today={today} upd={upd ? timeLabel(upd, today) : null} />
      {ps.failing.map((f) => <FailCard key={f.source} f={f} today={today} states={w.states} />)}

      <div className="w-week" role="group" aria-label="Day">
        {week.map((d) => {
          const v = val(idx, d, "hrv"), dn = normalOf(all, "hrv", d);
          return (
            <button key={d} className="w-day" aria-pressed={d === day} onClick={() => setDay(d)}
              aria-label={`${dayLabel(d)}, ${v === null ? "no data" : `HRV ${v}`}`}>
              {weekdayLetter(d)}
              <Ring frac={ringFraction(v, dn.state === "ready" ? dn.median : null)} selected={d === day} empty={v === null} />
              <span className="n">{Number(d.slice(8))}</span>
            </button>
          );
        })}
      </div>

      {missingLastNight ? (
        <section className="w-card w-hero" aria-label="Last night not in yet">
          <div className="w-row"><span className="w-tt">Last night</span><span className="w-mute">{nightLabel(day)}</span></div>
          <div style={{ margin: "0 auto" }}><Gauge size={120} r={50} stroke={10} frac={null} dashed /></div>
          <span className="w-delta">Your Loop hasn't synced last night yet</span>
          <span className="w-mute">Open Polar Flow so the Loop syncs, then come back here. Yesterday's values stay below.</span>
        </section>
      ) : n.state === "building" ? (
        <button className="w-card w-hero" onClick={onHrv} aria-label={`HRV ${hrv ?? "no value"}. Normal after 7 nights. Open HRV details`}>
          <div className="w-row"><span className="w-tt">Last night</span><span className="w-mute">{nightLabel(day)}</span></div>
          <div className="w-row" style={{ alignItems: "center" }}>
            <div><span className={`w-num${hrv === null ? " none" : ""}`} style={{ fontSize: 48 }}>{hrv ?? "—"}</span> <span className="w-mute">ms HRV</span></div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8, textAlign: "left", paddingLeft: 16, borderLeft: "1px solid var(--line)" }}>
              <span style={{ fontSize: 15 }}>Your normal shows after 7 nights.</span>
              <div className="w-build" aria-hidden="true">{Array.from({ length: 7 }, (_, i) => <span key={i} className={i < n.nights ? "on" : ""} />)}</div>
              <span className="w-mute">{n.nights} of 7 nights</span>
            </div>
          </div>
        </button>
      ) : (
        <button className="w-card w-hero" onClick={onHrv}
          aria-label={`Last night HRV ${hrv ?? "no value"} ms, normal ${Math.round(n.median)} ms. Open HRV details`}>
          <div className="w-row"><span className="w-tt">Last night</span><span className="w-mute">{nightLabel(day)}</span></div>
          <div className="w-gauge-wrap">
            <Gauge size={210} r={78} stroke={14} frac={ringFraction(hrv, n.median)} tick />
            <div className="w-gauge-c"><span className={`w-num${hrv === null ? " none" : ""}`}>{hrv ?? "—"}</span><span className="u">MS · HRV</span></div>
          </div>
          {n.delta !== null && <span className="w-delta">{deltaText(n.delta, "ms")}</span>}
          <span className="w-mute">Normal {Math.round(n.median)} ms · median of {n.nights} nights in the last 28</span>
        </button>
      )}

      <div className="w-tiles">{TILES.map((t) => <Tile key={t.field} t={t} idx={idx} day={day} fallback={fallback} all={all} />)}</div>

      {sleep !== null && (
        <section className="w-card" aria-label={`Sleep ${fmtDur(sleep)}`}>
          <div className="w-row"><span className="w-tt">Sleep</span>{sourceLabel("sleepSecs", row?.src.sleepSecs) && <span className="w-tag">{sourceLabel("sleepSecs", row?.src.sleepSecs)}</span>}</div>
          <div className="w-row"><span className="w-num" style={{ fontSize: 40 }}>{fmtDur(sleep)}</span>
            {sleepN.state === "ready" && <span className="w-mute">Normal {fmtDur(sleepN.median)}</span>}</div>
          {stageTotal > 0 && (<>
            <div className="w-sleep-bar" aria-hidden="true">
              {stages.map((s, i) => s ? <span key={i} style={{ flex: s, background: ["var(--text)", "var(--stage-rem)", "var(--text-4)", "var(--line-strong)"][i] }} /> : null)}
            </div>
            <div className="w-legend">
              {["Deep", "REM", "Light", "Woken"].map((k, i) => (
                <div key={k}><i style={{ background: ["var(--text)", "var(--stage-rem)", "var(--text-4)", "var(--line-strong)"][i] }} />{k}<b>{fmtDur(stages[i])}</b></div>
              ))}
            </div>
          </>)}
        </section>
      )}

      {(score !== null || rech !== null || ans !== null) && (
        <section className="w-card out" aria-label="Polar's scores">
          <div><div className="w-tt">Polar's scores</div><div className="w-mute">Polar's own calculation, not a measurement.</div></div>
          <div>
            {score !== null && <div className="w-score"><span>Sleep score</span><span><span className="w-num">{score}</span><small>/ 100</small></span></div>}
            {rech !== null && <div className="w-score"><span>Nightly Recharge</span><span><span className="w-num">{RECHARGE_LABEL[rech] ?? rech}</span><small>· {rech} of 6</small></span></div>}
            {ans !== null && <div className="w-score"><span>ANS charge</span><span><span className="w-num">{signed(ans, 1)}</span><small>on −10…+10</small></span></div>}
          </div>
        </section>
      )}

      <section className="w-card" aria-label="Activity">
        <div className="w-row"><span className="w-tt">Activity</span>{sourceLabel("steps", row?.src.steps) && <span className="w-tag">{sourceLabel("steps", row?.src.steps)}</span>}</div>
        <div className="w-act">
          {[[val(idx, day, "steps"), day === today ? "Steps so far" : "Steps"], [val(idx, yest, "steps"), "Steps yesterday"], [val(idx, yest, "activeKcal"), "Active kcal yest."]].map(([v, k]) => (
            <div key={k as string}><span className={`w-num${v === null ? " none" : ""}`}>{v === null ? "—" : Math.round(v as number).toLocaleString("en-US")}</span><span className="w-mute" style={{ fontSize: 12 }}>{k}</span></div>
          ))}
        </div>
      </section>

      <section className="w-src" aria-label="Sources">
        <span className="w-lbl">Sources</span>
        {w.states.map((s) => <div className="w-row" key={s.source}><span>{SOURCE_NAME[s.source]}</span><span>synced {timeLabel(s.last_success_at, today)}</span></div>)}
        {rejected.length ? rejected.map((l) => <span key={l} className="w-mute">{l}</span>)
          : <span className="w-mute">No values ignored {day === today ? "last night" : `on ${dayLabel(day)}`}. Each value shows the device it came from.</span>}
      </section>
    </div>
  );
}
```

  

- [x] **Step 6: Wire the tab** — `App.tsx`:
  - `type View = "today" | "plan" | "history" | "progress" | "wellness";`
  - `TABS`: append `{ v: "wellness", label: "Wellness", icon: "pulse" },`.
  - imports: `import Wellness from "./screens/Wellness";`, `import { useWellness } from "./state/useWellness";`.
  - in `Shell`, after `const today = useToday();`: `const wellness = useWellness(today);` and `const [wDay, setWDay] = useState(today);`.
  - in `go()`, before `setView(v)`: `if (v === "wellness") { setWDay(today); void wellness.refresh(); }`.
  - in the view switch, before the final `LogList` branch: `) : view === "wellness" ? ( <Wellness w={wellness.data} today={today} day={wDay} setDay={setWDay} onHrv={() => {}} />`. (`onHrv` gets the page in Task 5.)

- [x] **Step 7: Verify** — `cd apps/hyrox && npm test && npm run build` — Expected: all tests pass, build clean. Then `npm run dev`, open http://127.0.0.1:5190 at 390×844, sign in, tap Wellness: five tabs, screen renders the data (or "No wellness data yet" on an empty local stack).

- [x] **Step 8: Commit**

```bash
git add apps/hyrox/src/styles/tokens.css apps/hyrox/src/index.css apps/hyrox/src/styles/wellness.css apps/hyrox/src/components/Icon.tsx \
  apps/hyrox/src/components/WellnessGraphics.tsx apps/hyrox/src/screens/Wellness.tsx apps/hyrox/src/App.tsx
git commit -m "feat(app): Wellness tab (week strip, HRV hero, tiles, sleep, scores, activity, sources, edge states)"
```

---

### Task 5: HRV detail page

**Files:**
- Create: `apps/hyrox/src/screens/HrvDetail.tsx`
- Modify: `apps/hyrox/src/App.tsx`

**Security flag:** none

**Does NOT cover:** tapping a bar to change the day; normals other than HRV on this page.

- [x] **Step 1: Page** — `src/screens/HrvDetail.tsx`:

```tsx
// HRV detail (docs/design/hyrox-ui/wellness/wellness-handoff/screens/03). Full page over the tabs.
import { useState } from "react";
import { normalOf } from "../../supabase/functions/_shared/wellness";
import { Icon } from "../components/Icon";
import { addDays, dayLabel, shortDate } from "../lib/dates";
import type { WellnessData } from "../lib/wellnessdata";
import { byDay, dayShortUpper, firstDirect, flat, hrvBars, signed, sourceLabel, yRange } from "../lib/wellnessview";

const RANGES = [14, 28, 90] as const;

export default function HrvDetail({ w, day, today, onBack }: { w: WellnessData; day: string; today: string; onBack: () => void }) {
  const [range, setRange] = useState<(typeof RANGES)[number]>(28);
  const idx = byDay(w.days), all = flat(w.days);
  const n = normalOf(all, "hrv", day);
  const normal = n.state === "ready" ? n.median : null;
  const bars = hrvBars(idx, day, range);
  const [lo, hi] = yRange(bars.flatMap((b) => (b.hrv === null ? [] : [b.hrv])), normal);
  const pct = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  const hrv = n.today;
  const recent = Array.from({ length: 6 }, (_, i) => addDays(day, -i));
  const direct = firstDirect(w.days, "hrv");
  const withReading = n.nights;

  return (
    <div className="det" role="dialog" aria-label="Heart rate variability">
      <div className="det-top">
        <button className="det-back" aria-label="Back to wellness" onClick={onBack}><Icon name="chevron-left" size={18} />Wellness</button>
        <span className="det-kind">HEART RATE VARIABILITY</span>
      </div>
      <div className="det-body" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="w-row" style={{ alignItems: "flex-end" }}>
          <div>
            <div className="w-mute">{day === today ? `Last night · ${dayLabel(day)}` : `Night of ${dayLabel(day)}`}</div>
            <span className={`w-num${hrv === null ? " none" : ""}`} style={{ fontSize: 56 }}>{hrv ?? "—"}</span> <span className="w-mute" style={{ fontSize: 18 }}>ms</span>
          </div>
          {normal !== null && n.state === "ready" && n.delta !== null && (
            <div style={{ textAlign: "right" }}><div className="w-num" style={{ fontSize: 22 }}>{signed(Math.round(n.delta), 0)}</div><div className="w-mute">vs normal {Math.round(normal)}</div></div>
          )}
        </div>

        <div className="seg w-seg" role="group" aria-label="Range">
          {RANGES.map((r) => <button key={r} aria-pressed={range === r} onClick={() => setRange(r)}>{r} NIGHTS</button>)}
        </div>

        <div className="w-chart" aria-hidden="true" style={{ gap: range === 90 ? 1 : 3 }}>
          {bars.map((b) => b.hrv === null
            ? <div key={b.day} className="gap"><i /></div>
            : <div key={b.day} className={`bar${b.day === day ? " sel" : ""}`} style={{ height: pct(b.hrv) }} />)}
          {normal !== null && <div className="norm" style={{ bottom: pct(normal) }} />}
        </div>
        <div className="w-axis"><span>{shortDate(bars[0].day)}</span><span>{shortDate(day)}</span></div>
        <div className="w-axis" style={{ justifyContent: "flex-start", gap: 16 }}>
          {normal !== null && <span>- - Normal {Math.round(normal)} ms</span>}<span>○ No night recorded</span>
        </div>

        <section className="w-card" aria-label="What normal means">
          <span className="w-tt">What "normal" means</span>
          <p style={{ fontSize: 15, color: "var(--text-2)" }}>
            The middle value of the nights with an HRV reading in the 28 days before. Nights with no reading are skipped, never counted as zero. It shows once 7 nights exist.
          </p>
          <span className="w-mute">{withReading} of 28 nights have a reading.</span>
        </section>

        <span className="w-tt">Recent nights</span>
        <div className="w-nights">
          {recent.map((d) => {
            const v = idx.get(d)?.vals.hrv;
            const dn = normalOf(all, "hrv", d);
            const delta = typeof v === "number" && dn.state === "ready" ? Math.round(v - dn.median) : null;
            return (
              <div className="w-night" key={d}>
                <span className="d">{dayShortUpper(d)}</span>
                <span className="s">{typeof v === "number" ? sourceLabel("hrv", idx.get(d)?.src.hrv) : "NO NIGHT RECORDED"}</span>
                <span className={`w-num${typeof v === "number" ? "" : " none"}`}>{typeof v === "number" ? v : "—"}</span>
                <span className="dl">{delta === null ? "" : signed(delta, 0)}</span>
              </div>
            );
          })}
        </div>
        {direct && (
          <span className="w-mute">Nights before {shortDate(direct)} are Polar Loop history, stored by Intervals.icu. From {shortDate(direct)} they come straight from Polar.</span>
        )}
      </div>
    </div>
  );
}
```

- [x] **Step 2: Wire** — `App.tsx`: `import HrvDetail from "./screens/HrvDetail";`; state `const [hrvOpen, setHrvOpen] = useState(false);`; in `go()` add `setHrvOpen(false);`; Wellness gets `onHrv={() => setHrvOpen(true)}`; with the other pages: `{hrvOpen && wellness.data && !openLog && <HrvDetail w={wellness.data} day={wDay} today={today} onBack={() => setHrvOpen(false)} />}`.

- [x] **Step 3: Verify** — `npm test && npm run build`: pass. Dev server: Wellness → tap the hero → HRV page; 14/28/90 switch; back returns to Wellness.

- [x] **Step 4: Commit**

```bash
git add apps/hyrox/src/screens/HrvDetail.tsx apps/hyrox/src/App.tsx
git commit -m "feat(app): HRV detail page (range, bars with gaps, normal line, recent nights)"
```

---

### Task 6: Today "Last night" card

**Files:**
- Create: `apps/hyrox/src/components/LastNightCard.tsx`
- Modify: `apps/hyrox/src/screens/Today.tsx`, `apps/hyrox/src/App.tsx`

**Security flag:** none

**Does NOT cover:** the card on the no-plan Today (only the plan Today gets it).

- [x] **Step 1: Card** — `src/components/LastNightCard.tsx`:

```tsx
// Today's "Last night" card (wellness-handoff/screens/02). Opens the Wellness tab on today.
import { normalOf } from "../../supabase/functions/_shared/wellness";
import type { WellnessData } from "../lib/wellnessdata";
import { byDay, flat, fmtDurShort, pageState, ringFraction, signed, val } from "../lib/wellnessview";
import { Icon } from "./Icon";
import { Gauge } from "./WellnessGraphics";

export default function LastNightCard({ w, today, onOpen }: { w: WellnessData | null; today: string; onOpen: () => void }) {
  if (!w) return null;
  const ps = pageState(w.days, w.states, today, new Date());
  if (ps.nothingSynced) return null;
  const idx = byDay(w.days);
  const n = normalOf(flat(w.days), "hrv", today);
  const hrv = val(idx, today, "hrv"), sleep = val(idx, today, "sleepSecs"), shr = val(idx, today, "avgSleepingHR");
  const missing = hrv === null && sleep === null;
  const delta = n.state === "ready" && n.delta !== null ? signed(Math.round(n.delta), 0) : null;
  const label = missing ? "Last night not in yet. Open Wellness"
    : `Last night: HRV ${hrv ?? "no value"} ms, sleep ${fmtDurShort(sleep)}, sleeping HR ${shr ?? "no value"}. Open Wellness`;
  return (
    <button className="w-card w-ln" onClick={onOpen} aria-label={label}>
      <div className="w-row"><span className="w-tt">Last night</span><span className="w-mute" style={{ display: "flex", alignItems: "center", gap: 2 }}>Wellness<Icon name="chevron-right" size={16} /></span></div>
      {missing ? <span className="w-mute" style={{ fontSize: 15 }}>Last night not in yet</span> : (
        <div className="w-ln-cols">
          <div>
            <Gauge size={46} r={18} stroke={5} frac={ringFraction(hrv, n.state === "ready" ? n.median : null)} />
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span><span className="w-num">{hrv ?? "—"}</span> <span className="k">ms</span></span>
              <span className="k">HRV{delta ? ` · ${delta}` : ""}</span>
            </div>
          </div>
          <div><span className="w-num">{fmtDurShort(sleep)}</span><span className="k">Sleep</span></div>
          <div><span className="w-num">{shr ?? "—"}</span><span className="k">Sleeping HR</span></div>
        </div>
      )}
    </button>
  );
}
```

- [x] **Step 2: Slot** — `Today.tsx`: props gain `wellness: WellnessData | null; onWellness: () => void;` (import the type from `../lib/wellnessdata`, the card from `../components/LastNightCard`). Insert right after the `.blockp` `</div>`:

```tsx
      <LastNightCard w={wellness} today={today} onOpen={onWellness} />
```

- [x] **Step 3: Wire** — `App.tsx` Today element: add `wellness={wellness.data} onWellness={() => go("wellness")}` (`go` already selects today and refreshes).

- [x] **Step 4: Verify** — `npm test && npm run build`; existing `e2e/today-plan.spec.ts` still passes (`npm run e2e -- today-plan`; on an empty local stack the card is hidden, so Today is unchanged).

- [x] **Step 5: Commit**

```bash
git add apps/hyrox/src/components/LastNightCard.tsx apps/hyrox/src/screens/Today.tsx apps/hyrox/src/App.tsx
git commit -m "feat(app): Last night card on Today"
```

---

### Task 7: e2e screen test, docs

**Files:**
- Create: `apps/hyrox/e2e/wellness.spec.ts`
- Modify: `CLAUDE.md` (HYROX app section)

**Security flag:** none

**Does NOT cover:** the Edge Function in the local stack (not served there; the refresh call fails and the page shows the seeded rows — that is the "failed call" path).

- [x] **Step 1: Spec** — `e2e/wellness.spec.ts`:

```ts
// Wellness tab (wellness-handoff 01-03): tab → select a day → HRV page → back; Today card. Seeds wellness rows
// with the local secret key, removes them after.
import { expect, test } from "@playwright/test";
import { rest, shot, signIn } from "./stack";

const DAYS = Array.from({ length: 10 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
let athlete = "";

test.beforeAll(async () => {
  athlete = (await (await rest("athletes?select=id")).json())[0].id;
  await rest("wellness_days", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify(DAYS.map((day, i) => ({
    athlete_id: athlete, day, vals: { hrv: 50 + i, sleepSecs: 25000 + i * 60, avgSleepingHR: 56, deepSecs: 4900, remSecs: 5400, lightSecs: 15000, interruptionSecs: 1080, steps: 9000 },
    src: { hrv: "polar", sleepSecs: "polar", avgSleepingHR: "polar", steps: "polar" }, rejected: {}, resolved_at: "2026-12-10T07:00:00Z",
  }))) });
  await rest("wellness_sync_state", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify(["polar", "intervals"].map((source) => ({
    athlete_id: athlete, source, last_attempt_at: "2026-12-10T06:00:00Z", last_success_at: "2026-12-10T06:00:00Z", last_error: null,
  }))) });
});
test.afterAll(async () => {
  await rest(`wellness_days?athlete_id=eq.${athlete}`, { method: "DELETE" });
  await rest(`wellness_sync_state?athlete_id=eq.${athlete}`, { method: "DELETE" });
});

test("Today card → Wellness tab → day → HRV page → back", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-12-10T12:00:00"));
  await signIn(page);
  await page.getByRole("button", { name: /^Last night: HRV 59 ms/ }).click();
  await expect(page.getByRole("heading", { name: "WELLNESS" })).toBeVisible();
  await expect(page.getByText("Sleeping HR")).toBeVisible();
  await shot(page, "w01-wellness", true);
  await page.getByRole("button", { name: /^Mon 7 Dec, HRV 56/ }).click();
  await expect(page.getByText("Sun 6 → Mon 7")).toBeVisible();
  await page.getByRole("button", { name: /Open HRV details/ }).click();
  await expect(page.getByRole("dialog", { name: "Heart rate variability" })).toBeVisible();
  await page.getByRole("button", { name: "90 NIGHTS" }).click();
  await shot(page, "w03-hrv");
  await page.getByRole("button", { name: "Back to wellness" }).click();
  await expect(page.getByRole("heading", { name: "WELLNESS" })).toBeVisible();
});
```

  Check the table columns against `supabase/migrations/20261208000000_wellness.sql` before running (column names, `resolved_at` default) and adjust the seed. If `dayLabel` gives a different format than `Mon 7 Dec`, match the aria-label to it.

- [x] **Step 2: Run** — local stack up (`pnpm dlx supabase start`, seed, set-password as in `e2e/stack.ts`), then `cd apps/hyrox && npm run e2e -- wellness today-plan` — Expected: PASS. Compare `test-results/screens/w01-wellness-full.png` and `w03-hrv.png` with `screens/01` and `03` (layout + copy).

- [x] **Step 3: Docs** — `CLAUDE.md`, HYROX app section, under the `- Wellness: ...` line add:

```markdown
- The app's Wellness tab (5th tab) and Today's "Last night" card read `wellness_days` / `wellness_sync_state`
  and call the `wellness` function on open; HRV normal = `normalOf` (median, 28 days, 7 nights). Read-only.
```

- [x] **Step 4: Full check** — `cd apps/hyrox && npm test && npm run build` — Expected: all pass.

- [x] **Step 5: Commit**

```bash
git add apps/hyrox/e2e/wellness.spec.ts CLAUDE.md
git commit -m "test(app): wellness e2e; docs"
```

---

## Done when

- Five tabs, Wellness last; Today unchanged except the card.
- Screens match `screens/01–04` in layout and copy (with deltas 3–11 above), tokens and fonts only.
- No missing value shows as 0; every value shows its source tag.
- `npm test`, `npm run build`, `npm run e2e -- wellness today-plan` pass.
- Athlete checks it on the phone after deploy (deploy = the usual app deploy; no Supabase change in this slice).
