# App Wellness 2a (Cloud Data Path + Coach Mirror) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-optimized:subagent-driven-development (recommended) or superpowers-optimized:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wellness lives in Supabase, refreshed by a `wellness` Edge Function (Polar + Intervals.icu) on app open and every morning; the PC coach copies it down instead of fetching.

**Architecture:** One TypeScript module `apps/hyrox/supabase/functions/_shared/wellness.ts` holds the normalisers, the resolver (slice-1 rules), `hrvNormal()` and the function's `runWellness()` handler with injected deps (pattern: `_shared/watch.ts`). `functions/wellness/index.ts` wires Supabase + secrets. A migration adds four tables, RLS and a pg_cron tick reading its URL + secret from Vault. Python keeps the Polar OAuth exchange (token saved to Supabase), uploads local history once, and `resilio wellness sync` mirrors Supabase into `data/wellness/` in the slice-1 file format.

**Tech Stack:** TypeScript (Deno Edge Function + Vitest), Postgres (Supabase migration, RLS, pg_cron, pg_net, Vault), Python 3.12 (httpx `SupabaseRest`, Typer, pytest).

**Spec:** `docs/superpowers-optimized/specs/2026-12-07-app-wellness-cloud-design.md`

**Assumptions:**
- Single athlete. The cron tick runs every athlete with a `polar_tokens` row, but the Intervals.icu key is one function secret, so it is applied to each of them. Will NOT be correct for a second athlete with another Intervals.icu account (non-goal).
- Polar endpoints and shapes as verified live on 2026-12-07 (`{"nights": []}`, `{"recharges": []}`, bare list for `/users/activities` keyed by `start_time`). Will NOT handle a changed shape except as a `schema` error.
- Hosted Supabase has `pg_cron`, `pg_net` and Vault (standard). Will NOT schedule anything if the two Vault secrets are missing (the tick returns quietly; the coach's 36 h warning catches it).
- The function is deployed with `verify_jwt: false` (like `watch-plan`) and authenticates itself: cron secret header, service-role bearer, or a signed-in user.

**Deviations from the spec (decided while planning):**
- The handler lives in `_shared/wellness.ts` with the rules (one file), because Deno needs `.ts` import suffixes that the app's `tsc` rejects; `watch.ts` uses the same layout.
- `resilio wellness rebuild` is removed (resolving is cloud-only); `resilio wellness push-history` asks the function to rebuild.
- `config/settings.yaml` → `wellness.source_priority` is removed (priority now lives in `DEFAULT_PRIORITY` in TS).
- The mirror refuses to drop local days the cloud does not have (guards the window before `push-history`).

**🧑 = athlete action** (secrets, production database, deploy). Claude never sees or prints secret values.

**Branch:** `feat/app-wellness-cloud`. The Sunday automation runs whatever branch is checked out in `C:\Users\simon\resilio-plus`: finish Task 8 (parity) before Sunday 07:30, or switch the folder back to `main`.

---

## File structure

| File | Responsibility |
|---|---|
| Create `apps/hyrox/supabase/functions/_shared/wellness.ts` | rules (normalisers, catalogue, priority, bounds, resolver, `hrvNormal`) + `runWellness()` handler (no Deno/Supabase) |
| Create `apps/hyrox/supabase/functions/wellness/index.ts` | Deno wiring: auth (cron secret / service role / user), Supabase store, secrets |
| Modify `apps/hyrox/supabase/config.jsonc` | `"wellness": { "verify_jwt": false }` |
| Create `apps/hyrox/supabase/migrations/20261208000000_wellness.sql` | tables, grants, RLS, `wellness_cron_tick()`, cron schedule |
| Create `apps/hyrox/supabase/tests/wellness_rls.sql` | RLS checks |
| Create `apps/hyrox/src/lib/wellness.test.ts`, `apps/hyrox/src/lib/wellness-run.test.ts` | Vitest |
| Create `apps/hyrox/src/lib/__fixtures__/wellness/{sleep,nightly_recharge,activities}.json` | synthetic fixtures (copies of slice-1 fixtures) |
| Rewrite `resilio/core/polar.py` | OAuth URL + code exchange; token store in Supabase; legacy token move |
| Rewrite `resilio/cli/commands/polar.py` | `auth url / exchange / status / move-token` |
| Create `resilio/core/wellness_cloud.py` | mirror Supabase → `data/wellness/`, `push_history`, `call_function`, stale warnings |
| Modify `resilio/core/wellness_store.py` | `replace_source`, `write_state` |
| Rewrite `resilio/core/wellness_sync.py`, `resilio/cli/commands/wellness.py` | `sync` = mirror; `push-history` |
| Create `scripts/wellness_parity.py` | rollout gate: cloud `wellness_days` vs local resolved files |
| Delete (Task 9) `resilio/core/polar_wellness.py`, `resilio/core/wellness_resolve.py`, `resilio/core/intervals.py` + their tests + `tests/fixtures/polar/` | retired |
| Modify `CLAUDE.md`, `docs/coaching/cli/cli_wellness.md`, `config/settings.yaml` | docs / config |

Run app tests from `apps/hyrox` (`npx vitest run <file>`), Python tests from the repo root (`poetry run pytest ...`). Commit right after each task with pathspec commits (`git add <files> && git commit -m ... -- <files>`).

---

### Task 1: Shared wellness rules (TypeScript)

**Files:**
- Create: `apps/hyrox/supabase/functions/_shared/wellness.ts` (rules part)
- Create: `apps/hyrox/src/lib/__fixtures__/wellness/sleep.json`, `nightly_recharge.json`, `activities.json` (copy of `tests/fixtures/polar/*.json`)
- Test: `apps/hyrox/src/lib/wellness.test.ts`

**Security flag:** `none`

**Does NOT cover:** fields outside `DEFAULT_PRIORITY` (ignored); wear-time completeness (slice 3).

- [x] **Step 1: Copy fixtures**

```bash
mkdir -p apps/hyrox/src/lib/__fixtures__/wellness
cp tests/fixtures/polar/sleep.json tests/fixtures/polar/nightly_recharge.json tests/fixtures/polar/activities.json apps/hyrox/src/lib/__fixtures__/wellness/
```

- [x] **Step 2: Write failing tests** — `apps/hyrox/src/lib/wellness.test.ts`

```ts
import { describe, expect, it } from "vitest";
import {
  BOUNDS, DEFAULT_PRIORITY, FIELDS, hrvNormal, normalizeIntervals, normalizePolarActivities,
  normalizePolarNights, normalizePolarRecharges, resolveDay, type RawRow,
} from "../../supabase/functions/_shared/wellness";
import sleep from "./__fixtures__/wellness/sleep.json";
import recharge from "./__fixtures__/wellness/nightly_recharge.json";
import activities from "./__fixtures__/wellness/activities.json";

const raw = (source: RawRow["source"], vals: Record<string, unknown>): Pick<RawRow, "source" | "vals"> =>
  ({ source, vals: vals as RawRow["vals"] });

describe("normalisers", () => {
  it("nights: stages summed, missing stays missing, wake date", () => {
    const rows = normalizePolarNights(sleep.nights, "t");
    expect(rows.map((r) => r.day)).toEqual(["2030-01-02", "2030-01-03"]);
    expect(rows[0]).toMatchObject({ source: "polar", grp: "sleep", device: "SYNTH-1", fetched_at: "t", provider_id: "sleep:2030-01-02" });
    expect(rows[0].vals).toEqual({ lightSecs: 15000, deepSecs: 5000, remSecs: 5400, sleepScore: 79, interruptionSecs: 1200, sleepSecs: 25400 });
    expect(rows[1].vals).not.toHaveProperty("sleepSecs");
    expect(rows[1].vals).not.toHaveProperty("deepSecs");
  });
  it("recharges map to slice-1 names", () => {
    expect(normalizePolarRecharges(recharge.recharges, "t")[0].vals).toEqual(
      { hrv: 63, avgSleepingHR: 58, breathingRate: 14.2, ansCharge: 3.1, rechargeStatus: 4 });
  });
  it("activities: bare list keyed by start_time, bad dates skipped", () => {
    const rows = normalizePolarActivities(activities, "t");
    expect(rows.map((r) => [r.day, r.vals])).toEqual([
      ["2030-01-02", { steps: 9100, activeKcal: 610 }], ["2030-01-03", { steps: 0, activeKcal: 120 }]]);
  });
  it("intervals keeps only known fields and skips empty days", () => {
    const rows = normalizeIntervals([{ id: "2030-01-15", restingHR: 58, hrv: null, ctl: 9, vo2max: 46 }, { id: "2030-01-16" }, "x"], "t");
    expect(rows).toEqual([{ source: "intervals", day: "2030-01-15", grp: "wellness", vals: { restingHR: 58, vo2max: 46 },
      provider_id: null, device: null, fetched_at: "t" }]);
  });
  it("invalid calendar dates are skipped", () => {
    expect(normalizePolarRecharges([{ date: "2030-02-30", heart_rate_avg: 58 }], "t")).toEqual([]);
  });
});

describe("resolveDay (ported from tests/unit/test_wellness_resolve.py)", () => {
  it("polar wins, src recorded", () => {
    const d = resolveDay([raw("polar", { hrv: 60 }), raw("intervals", { hrv: 55, restingHR: 50 })])!;
    expect(d.vals).toEqual({ hrv: 60, restingHR: 50 });
    expect(d.src).toEqual({ hrv: "polar", restingHR: "intervals" });
  });
  it("falls back when polar is missing", () => {
    expect(resolveDay([raw("intervals", { hrv: 55 })])!.src.hrv).toBe("intervals");
  });
  it("out of bounds rejected, falls back", () => {
    const d = resolveDay([raw("polar", { hrv: 400 }), raw("intervals", { hrv: 55, restingHR: 123 })])!;
    expect(d.vals).toEqual({ hrv: 55 });
    expect(d.rejected.hrv[0]).toEqual({ value: 400, source: "polar", reason: "outside 5-250" });
    expect(d.rejected.restingHR).toEqual([{ value: 123, source: "intervals", reason: "outside 30-100" }]);
  });
  it("zero steps = not worn", () => {
    expect(resolveDay([raw("polar", { steps: 0 }), raw("intervals", { steps: 8000 })])!.vals.steps).toBe(8000);
  });
  it("non-numbers and NaN rejected", () => {
    const d = resolveDay([raw("polar", { hrv: "n/a", sleepScore: Number.NaN })])!;
    expect(d.rejected.hrv[0].reason).toBe("not a number");
    expect(d.rejected.sleepScore[0].reason).toBe("not a number");
  });
  it("vo2max and restingHR only from intervals", () => {
    expect(resolveDay([raw("polar", { vo2max: 50, restingHR: 45 })])).toBeNull();
  });
  it("ansCharge and rechargeStatus bounds", () => {
    expect(resolveDay([raw("polar", { ansCharge: 15, rechargeStatus: 7 })])!.vals).toEqual({});
  });
  it("nothing at all → null", () => {
    expect(resolveDay([])).toBeNull();
  });
  it("catalogue covers priority and bounds", () => {
    for (const f of [...Object.keys(DEFAULT_PRIORITY), ...Object.keys(BOUNDS)]) expect(FIELDS).toHaveProperty(f);
  });
});

describe("hrvNormal", () => {
  const nights = (n: number, from = "2030-01-01") =>
    Array.from({ length: n }, (_, i) => ({ day: new Date(Date.parse(from) + i * 864e5).toISOString().slice(0, 10), hrv: 50 + i }));
  it("building below 7 nights", () => {
    expect(hrvNormal(nights(3), "2030-01-04")).toEqual({ state: "building", nights: 3, need: 7, today: null });
  });
  it("median of the 28 nights before the day, delta vs today", () => {
    const days = [...nights(10), { day: "2030-01-11", hrv: 70 }];
    expect(hrvNormal(days, "2030-01-11")).toEqual({ state: "ready", nights: 10, median: 54.5, today: 70, delta: 15.5 });
  });
  it("ignores nights older than 28 days and missing hrv", () => {
    const days = [{ day: "2029-11-01", hrv: 999 }, ...nights(7, "2030-01-01"), { day: "2030-01-08", hrv: null }];
    expect(hrvNormal(days, "2030-01-09")).toMatchObject({ state: "ready", nights: 7, median: 53 });
  });
});
```

- [x] **Step 3: Run to verify failure**

Run: `cd apps/hyrox && npx vitest run src/lib/wellness.test.ts`
Expected: FAIL — cannot resolve `../../supabase/functions/_shared/wellness`

- [x] **Step 4: Implement** — `apps/hyrox/supabase/functions/_shared/wellness.ts`

```ts
// Wellness core shared by the `wellness` Edge Function (index.ts wires Deno + Supabase) and the app:
// Polar AccessLink / Intervals.icu rows → raw records, one value per field per day (priority,
// plausibility bounds, provenance), HRV vs the athlete's normal, and the fetch/resolve handler.
// No Deno or Supabase imports here, so it runs under Vitest with fakes.

export type Source = "polar" | "intervals";
export const SOURCES: Source[] = ["polar", "intervals"];
export type Grp = "sleep" | "nightly_recharge" | "activity" | "wellness";
export type Vals = Record<string, number>;

export interface RawRow {
  source: Source; day: string; grp: Grp; vals: Vals;
  provider_id: string | null; device: string | null; fetched_at: string | null;
}
export interface Rejection { value: unknown; source: Source; reason: string }
export interface DayResolved { vals: Vals; src: Record<string, Source>; rejected: Record<string, Rejection[]> }

/** field → unit + origin (measured sensor value or a vendor score). */
export const FIELDS: Record<string, { unit: string; origin: "measured" | "provider_derived" }> = {
  hrv: { unit: "ms", origin: "measured" },
  avgSleepingHR: { unit: "bpm", origin: "measured" },
  restingHR: { unit: "bpm", origin: "measured" },
  sleepSecs: { unit: "s", origin: "measured" },
  lightSecs: { unit: "s", origin: "measured" },
  deepSecs: { unit: "s", origin: "measured" },
  remSecs: { unit: "s", origin: "measured" },
  interruptionSecs: { unit: "s", origin: "measured" },
  sleepScore: { unit: "1-100", origin: "provider_derived" },
  breathingRate: { unit: "breaths/min", origin: "measured" },
  ansCharge: { unit: "-10..10", origin: "provider_derived" },
  rechargeStatus: { unit: "1-6", origin: "provider_derived" },
  steps: { unit: "steps", origin: "measured" },
  activeKcal: { unit: "kcal", origin: "provider_derived" },
  vo2max: { unit: "ml/kg/min", origin: "provider_derived" },
};

const POLAR_FIRST: Source[] = ["polar", "intervals"];
export const DEFAULT_PRIORITY: Record<string, Source[]> = {
  ...Object.fromEntries([
    "hrv", "avgSleepingHR", "sleepSecs", "lightSecs", "deepSecs", "remSecs", "interruptionSecs",
    "sleepScore", "breathingRate", "ansCharge", "rechargeStatus", "steps", "activeKcal",
  ].map((f) => [f, POLAR_FIRST])),
  restingHR: ["intervals"],
  vo2max: ["intervals"],
};

export const BOUNDS: Record<string, [number, number]> = {
  restingHR: [30, 100], avgSleepingHR: [30, 110], hrv: [5, 250], sleepSecs: [3600, 57600],
  breathingRate: [6, 30], sleepScore: [0, 100], steps: [1, 100000], vo2max: [20, 90],
  ansCharge: [-10, 10], rechargeStatus: [1, 6],
};

const SLEEP_FIELDS: Record<string, string> = {
  light_sleep: "lightSecs", deep_sleep: "deepSecs", rem_sleep: "remSecs",
  sleep_score: "sleepScore", total_interruption_duration: "interruptionSecs",
};
const RECHARGE_FIELDS: Record<string, string> = {
  heart_rate_variability_avg: "hrv", heart_rate_avg: "avgSleepingHR", breathing_rate_avg: "breathingRate",
  ans_charge: "ansCharge", nightly_recharge_status: "rechargeStatus",
};
const ACTIVITY_FIELDS: Record<string, string> = { steps: "steps", active_calories: "activeKcal" };
const INTERVALS_FIELDS = ["restingHR", "hrv", "sleepSecs", "sleepScore", "avgSleepingHR", "vo2max", "steps"];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** "YYYY-MM-DD" from the first 10 chars when it is a real calendar date, else null. */
export function day10(v: unknown): string | null {
  const s = String(v ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s ? null : s;
}

function pick(row: Obj, map: Record<string, string>): Vals {
  const out: Vals = {};
  for (const [src, dst] of Object.entries(map)) {
    const v = row[src];
    if (v !== null && v !== undefined) out[dst] = v as number;
  }
  return out;
}

const record = (source: Source, day: string, grp: Grp, vals: Vals, fetchedAt: string, providerId: string | null,
  device: string | null): RawRow => ({ source, day, grp, vals, provider_id: providerId, device, fetched_at: fetchedAt });

/** Polar `date` is the local wake-up date (verified 2026-12-07 against Intervals.icu). */
export function normalizePolarNights(rows: unknown[], fetchedAt: string): RawRow[] {
  const out: RawRow[] = [];
  for (const row of rows) {
    if (!isObj(row)) continue;
    const day = day10(row.date);
    if (!day) continue;
    const vals = pick(row, SLEEP_FIELDS);
    const stages = [row.light_sleep, row.deep_sleep, row.rem_sleep];
    if (stages.every(isNum)) vals.sleepSecs = (stages as number[]).reduce((a, b) => a + b, 0);
    if (Object.keys(vals).length) {
      out.push(record("polar", day, "sleep", vals, fetchedAt, `sleep:${row.date}`, typeof row.device_id === "string" ? row.device_id : null));
    }
  }
  return out;
}

export function normalizePolarRecharges(rows: unknown[], fetchedAt: string): RawRow[] {
  const out: RawRow[] = [];
  for (const row of rows) {
    if (!isObj(row)) continue;
    const day = day10(row.date);
    if (!day) continue;
    const vals = pick(row, RECHARGE_FIELDS);
    if (Object.keys(vals).length) out.push(record("polar", day, "nightly_recharge", vals, fetchedAt, `recharge:${row.date}`, null));
  }
  return out;
}

/** /users/activities is a bare list with no `date`: the day is the local date of `start_time`. */
export function normalizePolarActivities(rows: unknown[], fetchedAt: string): RawRow[] {
  const out: RawRow[] = [];
  for (const row of rows) {
    if (!isObj(row)) continue;
    const day = day10(row.start_time);
    if (!day) continue;
    const vals = pick(row, ACTIVITY_FIELDS);
    if (Object.keys(vals).length) out.push(record("polar", day, "activity", vals, fetchedAt, `activity:${day}`, null));
  }
  return out;
}

export function normalizeIntervals(rows: unknown[], fetchedAt: string): RawRow[] {
  const out: RawRow[] = [];
  for (const row of rows) {
    if (!isObj(row)) continue;
    const day = day10(row.id);
    if (!day) continue;
    const vals: Vals = {};
    for (const f of INTERVALS_FIELDS) if (row[f] !== null && row[f] !== undefined) vals[f] = row[f] as number;
    if (Object.keys(vals).length) out.push(record("intervals", day, "wellness", vals, fetchedAt, null, null));
  }
  return out;
}

export function reason(field: string, value: unknown, bounds: Record<string, [number, number]> = BOUNDS): string | null {
  if (typeof value !== "number" || Number.isNaN(value)) return "not a number";
  const b = bounds[field];
  if (b && !(value >= b[0] && value <= b[1])) return `outside ${b[0]}-${b[1]}`;
  return null;
}

/** One day: the first plausible value per field in priority order. Null when nothing at all. */
export function resolveDay(rows: Pick<RawRow, "source" | "vals">[], priority: Record<string, Source[]> = DEFAULT_PRIORITY,
  bounds: Record<string, [number, number]> = BOUNDS): DayResolved | null {
  const flat: Partial<Record<Source, Obj>> = {};
  for (const r of rows) {
    const f = (flat[r.source] ??= {});
    for (const [k, v] of Object.entries(r.vals ?? {})) if (v !== null && v !== undefined && !(k in f)) f[k] = v;
  }
  const out: DayResolved = { vals: {}, src: {}, rejected: {} };
  for (const [field, order] of Object.entries(priority)) {
    for (const source of order) {
      const value = flat[source]?.[field];
      if (value === null || value === undefined) continue;
      const why = reason(field, value, bounds);
      if (why) { (out.rejected[field] ??= []).push({ value, source, reason: why }); continue; }
      out.vals[field] = value as number;
      out.src[field] = source;
      break;
    }
  }
  return Object.keys(out.src).length || Object.keys(out.rejected).length ? out : null;
}

export type HrvNormal =
  | { state: "building"; nights: number; need: number; today: number | null }
  | { state: "ready"; nights: number; median: number; today: number | null; delta: number | null };

/** Last night vs the median of the 28 nights before it; "ready" from 7 nights. Replaced by slice-3 baselines. */
export function hrvNormal(days: { day: string; hrv?: number | null }[], onDay: string, window = 28, need = 7): HrvNormal {
  const start = new Date(Date.parse(`${onDay}T00:00:00Z`) - window * 864e5).toISOString().slice(0, 10);
  const prior = days.filter((d) => d.day >= start && d.day < onDay && isNum(d.hrv)).map((d) => d.hrv as number).sort((a, b) => a - b);
  const t = days.find((d) => d.day === onDay)?.hrv;
  const today = isNum(t) ? t : null;
  if (prior.length < need) return { state: "building", nights: prior.length, need, today };
  const mid = Math.floor(prior.length / 2);
  const median = prior.length % 2 ? prior[mid] : (prior[mid - 1] + prior[mid]) / 2;
  return { state: "ready", nights: prior.length, median, today, delta: today === null ? null : Math.round((today - median) * 10) / 10 };
}
```

- [x] **Step 5: Run to verify pass**

Run: `cd apps/hyrox && npx vitest run src/lib/wellness.test.ts`
Expected: PASS (17 tests). If `import x from "...json"` fails type-checking later, add `"resolveJsonModule": true` to `apps/hyrox/tsconfig.json` compilerOptions (check first whether it is already on).

- [x] **Step 6: Commit**

```bash
git add apps/hyrox/supabase/functions/_shared/wellness.ts apps/hyrox/src/lib/wellness.test.ts apps/hyrox/src/lib/__fixtures__/wellness
git commit -m "feat(wellness): shared TS rules - normalisers, resolver, hrvNormal" -- apps/hyrox/supabase/functions/_shared/wellness.ts apps/hyrox/src/lib/wellness.test.ts apps/hyrox/src/lib/__fixtures__/wellness
```

---

### Task 2: `runWellness()` handler (fetch, throttle, resolve, state)

**Files:**
- Modify: `apps/hyrox/supabase/functions/_shared/wellness.ts` (append)
- Test: `apps/hyrox/src/lib/wellness-run.test.ts`

**Security flag:** `security` (handles the Polar token and the Intervals.icu key; must never echo them)

**Does NOT cover:** deleting `wellness_days` rows that resolve to nothing later (rare; left as is); Polar pagination (endpoints return their whole window).

- [x] **Step 1: Write failing tests** — `apps/hyrox/src/lib/wellness-run.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { runWellness, type RawRow, type StateRow, type WellnessDeps, type WellnessStore } from "../../supabase/functions/_shared/wellness";
import sleep from "./__fixtures__/wellness/sleep.json";
import recharge from "./__fixtures__/wellness/nightly_recharge.json";
import activities from "./__fixtures__/wellness/activities.json";

const NOW = new Date("2030-01-04T07:00:00Z");
const TOKEN = "polar-token-secret";
const KEY = "intervals-key-secret";

function store(init: { token?: string | null; state?: StateRow[]; raw?: RawRow[] } = {}) {
  const s = {
    raw: [...(init.raw ?? [])] as RawRow[], days: new Map<string, unknown>(), state: [...(init.state ?? [])] as StateRow[],
  };
  const api: WellnessStore = {
    polarToken: async () => (init.token === undefined ? TOKEN : init.token),
    state: async () => s.state,
    upsertRaw: async (rows) => {
      for (const r of rows) {
        const i = s.raw.findIndex((x) => x.source === r.source && x.day === r.day && x.grp === r.grp);
        if (i >= 0) s.raw[i] = r; else s.raw.push(r);
      }
    },
    rawFor: async (days) => (days === "all" ? s.raw : s.raw.filter((r) => days.includes(r.day))),
    upsertDays: async (rows) => { for (const r of rows) s.days.set(r.day, r); },
    saveState: async (row) => { s.state = [...s.state.filter((x) => x.source !== row.source), row]; },
  };
  return { s, api };
}

function http(routes: Record<string, { status: number; body?: unknown }>, seen: string[] = []): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    seen.push(`${url} ${JSON.stringify(init?.headers ?? {})}`);
    const key = Object.keys(routes).find((k) => url.includes(k));
    const r = key ? routes[key] : { status: 404 };
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status });
  }) as typeof fetch;
}

const ok = {
  "/v3/users/sleep": { status: 200, body: sleep },
  "/v3/users/nightly-recharge": { status: 200, body: recharge },
  "/v3/users/activities": { status: 200, body: activities },
  "/wellness?": { status: 200, body: [{ id: "2030-01-02", restingHR: 55, hrv: 50 }] },
};

function deps(over: Partial<WellnessDeps> = {}, st = store()): WellnessDeps {
  return { fetch: http(ok), now: () => NOW, store: st.api, intervals: { key: KEY, athleteId: "i1" }, ...over };
}

describe("runWellness", () => {
  it("fetches both sources, writes raw, resolves touched days, records state", async () => {
    const st = store();
    const seen: string[] = [];
    const out = await runWellness({}, deps({ fetch: http(ok, seen) }, st), { privileged: false });
    expect(out.status).toBe(200);
    const body = out.body as { sources: Record<string, { ok: boolean; days: number }>; resolved_days: number };
    expect(body.sources.polar).toMatchObject({ ok: true });
    expect(body.sources.intervals).toMatchObject({ ok: true, days: 1 });
    expect(body.resolved_days).toBe(2);
    const day = st.s.days.get("2030-01-02") as { vals: Record<string, number>; src: Record<string, string> };
    expect(day.vals).toMatchObject({ hrv: 63, restingHR: 55, sleepSecs: 25400, steps: 9100 });
    expect(day.src).toMatchObject({ hrv: "polar", restingHR: "intervals" });
    expect(st.s.state.map((x) => x.source).sort()).toEqual(["intervals", "polar"]);
    expect(seen.some((l) => l.includes(`Bearer ${TOKEN}`))).toBe(true);
    expect(JSON.stringify(out.body)).not.toContain(TOKEN);
    expect(JSON.stringify(out.body)).not.toContain(KEY);
  });

  it("throttles a user call within 15 min of the last attempt of both sources", async () => {
    const recent = new Date(NOW.getTime() - 5 * 60e3).toISOString();
    const st = store({ state: [
      { source: "polar", last_attempt_at: recent, last_success_at: recent, last_error: null },
      { source: "intervals", last_attempt_at: recent, last_success_at: recent, last_error: null }] });
    const seen: string[] = [];
    const out = await runWellness({}, deps({ fetch: http(ok, seen) }, st), { privileged: false });
    expect((out.body as { throttled: boolean }).throttled).toBe(true);
    expect(seen).toEqual([]);
  });

  it("privileged calls are never throttled", async () => {
    const recent = new Date(NOW.getTime() - 60e3).toISOString();
    const st = store({ state: [{ source: "polar", last_attempt_at: recent, last_success_at: recent, last_error: null },
      { source: "intervals", last_attempt_at: recent, last_success_at: recent, last_error: null }] });
    const out = await runWellness({}, deps({}, st), { privileged: true });
    expect((out.body as { throttled?: boolean }).throttled).toBeUndefined();
  });

  it("polar 401 is an auth error for polar only; intervals still saved", async () => {
    const st = store();
    const out = await runWellness({}, deps({ fetch: http({ ...ok, "/v3/users/sleep": { status: 401 } }) }, st), { privileged: false });
    const b = out.body as { sources: Record<string, { ok: boolean; error?: string }> };
    expect(b.sources.polar.ok).toBe(false);
    expect(b.sources.polar.error).toContain("reconnect");
    expect(b.sources.intervals.ok).toBe(true);
    expect(st.s.raw.every((r) => r.source === "intervals")).toBe(true);
    expect(st.s.state.find((x) => x.source === "polar")!.last_error).toContain("auth");
  });

  it("no polar token and no intervals config are config errors, not crashes", async () => {
    const out = await runWellness({}, deps({ intervals: null }, store({ token: null })), { privileged: false });
    const b = out.body as { sources: Record<string, { ok: boolean; error?: string }> };
    expect(b.sources.polar.error).toContain("isn't connected");
    expect(b.sources.intervals.error).toContain("not set up");
  });

  it("wrong polar shape is a schema error and writes no polar rows", async () => {
    const st = store();
    await runWellness({}, deps({ fetch: http({ ...ok, "/v3/users/nightly-recharge": { status: 200, body: { oops: 1 } } }) }, st), { privileged: false });
    expect(st.s.raw.some((r) => r.source === "polar")).toBe(false);
    expect(st.s.state.find((x) => x.source === "polar")!.last_error).toContain("schema");
  });

  it("rebuild all is privileged only and resolves every stored day", async () => {
    const stored: RawRow[] = [{ source: "intervals", day: "2025-11-20", grp: "wellness", vals: { hrv: 70 }, provider_id: null, device: null, fetched_at: null }];
    expect((await runWellness({ rebuild: "all" }, deps({}, store({ raw: stored })), { privileged: false })).status).toBe(403);
    const st = store({ raw: stored });
    const out = await runWellness({ rebuild: "all" }, deps({}, st), { privileged: true });
    expect(st.s.days.has("2025-11-20")).toBe(true);
    expect((out.body as { resolved_days: number }).resolved_days).toBe(3);
  });

  it("204 / 404 from polar mean no data, not an error", async () => {
    const out = await runWellness({}, deps({ fetch: http({ "/wellness?": ok["/wellness?"] }) }), { privileged: false });
    expect((out.body as { sources: Record<string, { ok: boolean }> }).sources.polar.ok).toBe(true);
  });
});
```

- [x] **Step 2: Run to verify failure**

Run: `cd apps/hyrox && npx vitest run src/lib/wellness-run.test.ts`
Expected: FAIL — `runWellness` is not exported

- [x] **Step 3: Implement** — append to `apps/hyrox/supabase/functions/_shared/wellness.ts`

```ts
// ---------------------------------------------------------------- handler

export const POLAR_API = "https://www.polaraccesslink.com/v3";
export const INTERVALS_API = "https://intervals.icu/api/v1";
export const THROTTLE_MS = 15 * 60e3;
const INTERVALS_DAYS = 14;
const RECONNECT = "reconnect with `resilio polar auth url`";

export interface StateRow { source: Source; last_attempt_at: string | null; last_success_at: string | null; last_error: string | null }
export interface DayRow { day: string; vals: Vals; src: Record<string, Source>; rejected: Record<string, Rejection[]>; resolved_at: string }
export interface WellnessStore {
  polarToken: () => Promise<string | null>;
  state: () => Promise<StateRow[]>;
  upsertRaw: (rows: RawRow[]) => Promise<void>;
  rawFor: (days: string[] | "all") => Promise<RawRow[]>;
  upsertDays: (rows: DayRow[]) => Promise<void>;
  saveState: (row: StateRow) => Promise<void>;
}
export interface WellnessDeps {
  fetch: typeof fetch;
  now: () => Date;
  store: WellnessStore;
  /** Intervals.icu API key + athlete id (function secrets); null when not set up. */
  intervals: { key: string; athleteId: string } | null;
}
export interface WellnessRequest { force?: boolean; rebuild?: "all" }
export interface SourceResult { ok: boolean; days: number; error?: string }

class SourceError extends Error {
  constructor(readonly kind: string, message: string) { super(message); }
}

async function getJson(deps: WellnessDeps, url: string, headers: Record<string, string>): Promise<unknown | null> {
  let res: Response;
  try {
    res = await deps.fetch(url, { headers: { Accept: "application/json", ...headers } });
  } catch {
    throw new SourceError("network", "provider unreachable");
  }
  if (res.status === 204 || res.status === 404) return null;
  if (res.status === 401 || res.status === 403) throw new SourceError("auth", "token rejected");
  if (res.status === 429) throw new SourceError("rate_limit", "rate limited, retry later");
  if (res.status !== 200) throw new SourceError("network", `provider returned ${res.status}`);
  try { return await res.json(); } catch { throw new SourceError("schema", "response is not JSON"); }
}

function listOf(data: unknown, key: string | null): unknown[] {
  if (data === null) return [];
  const rows = key === null ? data : isObj(data) ? data[key] : undefined;
  if (!Array.isArray(rows)) throw new SourceError("schema", `unexpected shape${key ? ` (${key})` : ""}`);
  return rows;
}

async function fetchPolar(deps: WellnessDeps, fetchedAt: string): Promise<RawRow[]> {
  const token = await deps.store.polarToken();
  if (!token) throw new SourceError("config", `Polar isn't connected: ${RECONNECT}`);
  const h = { Authorization: `Bearer ${token}` };
  try {
    const nights = listOf(await getJson(deps, `${POLAR_API}/users/sleep`, h), "nights");
    const recharges = listOf(await getJson(deps, `${POLAR_API}/users/nightly-recharge`, h), "recharges");
    const acts = listOf(await getJson(deps, `${POLAR_API}/users/activities`, h), null);
    return [...normalizePolarNights(nights, fetchedAt), ...normalizePolarRecharges(recharges, fetchedAt),
      ...normalizePolarActivities(acts, fetchedAt)];
  } catch (e) {
    if (e instanceof SourceError && e.kind === "auth") throw new SourceError("auth", `Polar token rejected: ${RECONNECT}`);
    throw e;
  }
}

async function fetchIntervals(deps: WellnessDeps, fetchedAt: string): Promise<RawRow[]> {
  if (!deps.intervals) throw new SourceError("config", "Intervals.icu is not set up on the server");
  const newest = fetchedAt.slice(0, 10);
  const oldest = new Date(Date.parse(`${newest}T00:00:00Z`) - INTERVALS_DAYS * 864e5).toISOString().slice(0, 10);
  const auth = `Basic ${btoa(`API_KEY:${deps.intervals.key}`)}`;
  const url = `${INTERVALS_API}/athlete/${encodeURIComponent(deps.intervals.athleteId)}/wellness?oldest=${oldest}&newest=${newest}`;
  return normalizeIntervals(listOf(await getJson(deps, url, { Authorization: auth }), null), fetchedAt);
}

/** Fetch + resolve. `privileged`: cron secret or service role (no throttle, may rebuild all). */
export async function runWellness(req: WellnessRequest, deps: WellnessDeps, opts: { privileged: boolean }): Promise<{ status: number; body: unknown }> {
  if (req.rebuild === "all" && !opts.privileged) return { status: 403, body: { error: "forbidden", message: "Rebuild is server-only." } };
  const now = deps.now();
  const stamp = now.toISOString();
  if (!opts.privileged && !req.force) {
    const state = await deps.store.state();
    const fresh = SOURCES.every((s) => {
      const at = state.find((x) => x.source === s)?.last_attempt_at;
      return at ? now.getTime() - Date.parse(at) < THROTTLE_MS : false;
    });
    if (fresh) return { status: 200, body: { throttled: true, state } };
  }
  const sources: Record<string, SourceResult> = {};
  const touched = new Set<string>();
  for (const [name, fetcher] of [["polar", fetchPolar], ["intervals", fetchIntervals]] as const) {
    let row: StateRow;
    try {
      const rows = await fetcher(deps, stamp);
      if (rows.length) await deps.store.upsertRaw(rows);
      rows.forEach((r) => touched.add(r.day));
      sources[name] = { ok: true, days: new Set(rows.map((r) => r.day)).size };
      row = { source: name, last_attempt_at: stamp, last_success_at: stamp, last_error: null };
    } catch (e) {
      const kind = e instanceof SourceError ? e.kind : "internal";
      const msg = e instanceof SourceError ? e.message : (e as Error)?.constructor?.name ?? "Error";
      sources[name] = { ok: false, days: 0, error: `${kind}: ${msg}` };
      const prev = (await deps.store.state()).find((x) => x.source === name);
      row = { source: name, last_attempt_at: stamp, last_success_at: prev?.last_success_at ?? null, last_error: `${kind}: ${msg}` };
    }
    await deps.store.saveState(row);
  }
  const raw = await deps.store.rawFor(req.rebuild === "all" ? "all" : [...touched]);
  const byDay = new Map<string, RawRow[]>();
  for (const r of raw) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  const dayRows: DayRow[] = [];
  for (const [day, rows] of byDay) {
    const res = resolveDay(rows);
    if (res) dayRows.push({ day, ...res, resolved_at: stamp });
  }
  if (dayRows.length) await deps.store.upsertDays(dayRows);
  return { status: 200, body: { sources, resolved_days: dayRows.length, synced_at: stamp } };
}
```

(`rebuild: "all"` test expects 3 resolved days: the stored 2025-11-20 plus the two fixture days fetched in the same run.)

- [x] **Step 4: Run to verify pass**

Run: `cd apps/hyrox && npx vitest run src/lib/wellness-run.test.ts src/lib/wellness.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add apps/hyrox/supabase/functions/_shared/wellness.ts apps/hyrox/src/lib/wellness-run.test.ts
git commit -m "feat(wellness): runWellness handler - fetch, throttle, resolve, sync state" -- apps/hyrox/supabase/functions/_shared/wellness.ts apps/hyrox/src/lib/wellness-run.test.ts
```

---

### Task 3: Migration + RLS test + Edge Function wiring

**Files:**
- Create: `apps/hyrox/supabase/migrations/20261208000000_wellness.sql`
- Create: `apps/hyrox/supabase/tests/wellness_rls.sql`
- Create: `apps/hyrox/supabase/functions/wellness/index.ts`
- Modify: `apps/hyrox/supabase/config.jsonc` (functions block, next to `"watch-log": { "verify_jwt": false }`)

**Security flag:** `security` (RLS, service-only token table, cron secret, function auth)

**Does NOT cover:** client writes to any wellness table (none allowed); multi-athlete Intervals.icu keys.

- [x] **Step 1: Migration**

```sql
-- Wellness in the cloud (spec 2026-12-07-app-wellness-cloud-design.md). The `wellness` Edge Function
-- fetches Polar AccessLink + Intervals.icu, writes wellness_raw, resolves wellness_days. The app and the
-- coach CLI read; only the service role writes. polar_tokens is service-role only.

create table public.polar_tokens (
  athlete_id    uuid primary key references public.athletes (id) on delete cascade,
  access_token  text not null,
  polar_user_id text not null,
  obtained_at   timestamptz not null,
  expires_at    timestamptz
);
revoke all on public.polar_tokens from anon, authenticated;
grant all on public.polar_tokens to service_role;
alter table public.polar_tokens enable row level security;   -- no policy: only the service role

create table public.wellness_raw (
  athlete_id  uuid not null references public.athletes (id) on delete cascade,
  source      text not null check (source in ('polar', 'intervals')),
  day         date not null,
  grp         text not null check (grp in ('sleep', 'nightly_recharge', 'activity', 'wellness')),
  vals        jsonb not null,
  provider_id text,
  device      text,
  fetched_at  timestamptz,
  primary key (athlete_id, source, day, grp)
);

create table public.wellness_days (
  athlete_id  uuid not null references public.athletes (id) on delete cascade,
  day         date not null,
  vals        jsonb not null,
  src         jsonb not null,
  rejected    jsonb not null default '{}'::jsonb,
  resolved_at timestamptz not null,
  primary key (athlete_id, day)
);

create table public.wellness_sync_state (
  athlete_id      uuid not null references public.athletes (id) on delete cascade,
  source          text not null check (source in ('polar', 'intervals')),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error      text,
  primary key (athlete_id, source)
);

revoke all on public.wellness_raw, public.wellness_days, public.wellness_sync_state from anon, authenticated;
grant select on public.wellness_raw, public.wellness_days, public.wellness_sync_state to authenticated;
grant all on public.wellness_raw, public.wellness_days, public.wellness_sync_state to service_role;
alter table public.wellness_raw        enable row level security;
alter table public.wellness_days       enable row level security;
alter table public.wellness_sync_state enable row level security;
create policy wellness_raw_own on public.wellness_raw for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));
create policy wellness_days_own on public.wellness_days for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));
create policy wellness_sync_state_own on public.wellness_sync_state for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));

-- Morning schedule. The function URL and the cron secret live in Vault (set once by the athlete, never
-- in the repo): vault secrets 'wellness_function_url' and 'wellness_cron_secret'. Missing → no-op.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create function public.wellness_cron_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare
  fn_url text;
  secret text;
begin
  select decrypted_secret into fn_url from vault.decrypted_secrets where name = 'wellness_function_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'wellness_cron_secret';
  if fn_url is null or secret is null then
    return;
  end if;
  perform net.http_post(
    url := fn_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', secret),
    body := '{}'::jsonb
  );
end $$;
revoke all on function public.wellness_cron_tick() from public, anon, authenticated;

select cron.schedule('wellness-morning', '0 5,7,9 * * *', 'select public.wellness_cron_tick()');
```

- [x] **Step 2: RLS test** — `apps/hyrox/supabase/tests/wellness_rls.sql` (same style as `rls_smoke.sql`)

```sql
-- Wellness RLS test. One transaction, rolled back.
-- Local:  docker exec -i supabase_db_hyrox psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/wellness_rls.sql
begin;
insert into auth.users (id, email, aud, role) values
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'w-a@test.invalid', 'authenticated', 'authenticated'),
  ('aaaaaaaa-0000-4000-8000-0000000000a2', 'w-b@test.invalid', 'authenticated', 'authenticated');
insert into public.athletes (id, auth_user_id, name) values
  ('11111111-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-0000000000a1', 'A'),
  ('11111111-0000-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-0000000000a2', 'B');
insert into public.wellness_days (athlete_id, day, vals, src, resolved_at) values
  ('11111111-0000-4000-8000-0000000000a1', '2030-01-02', '{"hrv": 60}', '{"hrv": "polar"}', now()),
  ('11111111-0000-4000-8000-0000000000a2', '2030-01-02', '{"hrv": 70}', '{"hrv": "polar"}', now());
insert into public.wellness_raw (athlete_id, source, day, grp, vals) values
  ('11111111-0000-4000-8000-0000000000a1', 'polar', '2030-01-02', 'nightly_recharge', '{"hrv": 60}');
insert into public.wellness_sync_state (athlete_id, source, last_success_at) values
  ('11111111-0000-4000-8000-0000000000a1', 'polar', now());
insert into public.polar_tokens (athlete_id, access_token, polar_user_id, obtained_at) values
  ('11111111-0000-4000-8000-0000000000a1', 'secret-token', '1', now());

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from public.wellness_days) <> 1 then raise exception 'A must see exactly its own wellness_days'; end if;
  if (select count(*) from public.wellness_raw) <> 1 then raise exception 'A must see its own wellness_raw'; end if;
  if (select count(*) from public.wellness_sync_state) <> 1 then raise exception 'A must see its own sync state'; end if;
end $$;
do $$ begin
  begin
    perform 1 from public.polar_tokens;
    raise exception 'polar_tokens must not be readable by authenticated';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.wellness_days (athlete_id, day, vals, src, resolved_at)
      values ('11111111-0000-4000-8000-0000000000a1', '2030-01-03', '{}', '{}', now());
    raise exception 'authenticated must not write wellness_days';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.wellness_cron_tick();
    raise exception 'authenticated must not run the cron tick';
  exception when insufficient_privilege then null;
  end;
end $$;
select 'wellness RLS: all checks passed';
rollback;
```

- [x] **Step 3: Edge Function** — `apps/hyrox/supabase/functions/wellness/index.ts`

```ts
// `wellness` Edge Function: fetch Polar AccessLink + Intervals.icu, resolve, store (logic in
// ../_shared/wellness.ts). Deployed with verify_jwt false; authenticates itself:
//   x-cron-secret == WELLNESS_CRON_SECRET → every athlete with a polar_tokens row (privileged)
//   Bearer <service role key>, body.athlete_id → that athlete (privileged; coach CLI)
//   Bearer <user JWT> → the caller's athlete (throttled to 15 min unless body.force)
// Function secrets: WELLNESS_CRON_SECRET, INTERVALS_ICU_API_KEY, INTERVALS_ICU_ATHLETE_ID.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { runWellness, type DayRow, type RawRow, type StateRow, type WellnessRequest, type WellnessStore } from "../_shared/wellness.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function storeFor(admin: SupabaseClient, athleteId: string): WellnessStore {
  const fail = (what: string, e: { message: string } | null) => { if (e) throw new Error(`${what}: db error`); };
  return {
    async polarToken() {
      const { data, error } = await admin.from("polar_tokens").select("access_token").eq("athlete_id", athleteId).maybeSingle();
      fail("token", error);
      return (data as { access_token: string } | null)?.access_token ?? null;
    },
    async state() {
      const { data, error } = await admin.from("wellness_sync_state").select("source,last_attempt_at,last_success_at,last_error").eq("athlete_id", athleteId);
      fail("state", error);
      return (data ?? []) as StateRow[];
    },
    async upsertRaw(rows: RawRow[]) {
      const { error } = await admin.from("wellness_raw").upsert(rows.map((r) => ({ athlete_id: athleteId, ...r })), { onConflict: "athlete_id,source,day,grp" });
      fail("raw", error);
    },
    async rawFor(days) {
      let q = admin.from("wellness_raw").select("source,day,grp,vals,provider_id,device,fetched_at").eq("athlete_id", athleteId);
      if (days !== "all") q = q.in("day", days.length ? days : ["1900-01-01"]);
      const { data, error } = await q.limit(100000);
      fail("raw read", error);
      return (data ?? []) as RawRow[];
    },
    async upsertDays(rows: DayRow[]) {
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await admin.from("wellness_days").upsert(rows.slice(i, i + 500).map((r) => ({ athlete_id: athleteId, ...r })), { onConflict: "athlete_id,day" });
        fail("days", error);
      }
    },
    async saveState(row: StateRow) {
      const { error } = await admin.from("wellness_sync_state").upsert({ athlete_id: athleteId, ...row }, { onConflict: "athlete_id,source" });
      fail("state save", error);
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method", message: "POST only." });
  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, serviceKey);
  let body: WellnessRequest & { athlete_id?: string } = {};
  try { body = await req.json(); } catch { body = {}; }

  const cronSecret = Deno.env.get("WELLNESS_CRON_SECRET") ?? "";
  const auth = req.headers.get("Authorization") ?? "";
  let athletes: string[] = [];
  let privileged = false;
  if (cronSecret && req.headers.get("x-cron-secret") === cronSecret) {
    const { data } = await admin.from("polar_tokens").select("athlete_id");
    athletes = ((data ?? []) as { athlete_id: string }[]).map((r) => r.athlete_id);
    privileged = true;
  } else if (auth === `Bearer ${serviceKey}`) {
    if (!body.athlete_id) return json(400, { error: "bad_request", message: "athlete_id required." });
    athletes = [body.athlete_id];
    privileged = true;
  } else {
    const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: me } = await user.auth.getUser();
    if (!me?.user) return json(401, { error: "auth", message: "Sign in first." });
    const { data: athlete } = await user.from("athletes").select("id").maybeSingle();
    if (!athlete) return json(403, { error: "auth", message: "This login is not linked to an athlete." });
    athletes = [(athlete as { id: string }).id];
  }

  const key = Deno.env.get("INTERVALS_ICU_API_KEY") ?? "";
  const iid = Deno.env.get("INTERVALS_ICU_ATHLETE_ID") ?? "";
  const results: unknown[] = [];
  for (const id of athletes) {
    const out = await runWellness({ force: body.force, rebuild: body.rebuild }, {
      fetch, now: () => new Date(), store: storeFor(admin, id), intervals: key && iid ? { key, athleteId: iid } : null,
    }, { privileged });
    if (athletes.length === 1) return json(out.status, out.body);
    results.push({ athlete_id: id, ...(out.body as object) });
  }
  return json(200, { athletes: results });
});
```

In `apps/hyrox/supabase/config.jsonc`, after the line `"watch-log": { "verify_jwt": false }` add a comma to that line and the new line:

```jsonc
    "wellness": { "verify_jwt": false }
```

- [x] **Step 4: Verify locally (only if the local Supabase stack is running)**

Run: `docker ps --format "{{.Names}}" | grep supabase_db_hyrox` — if present:
`cd apps/hyrox && npx supabase db reset` then
`docker exec -i supabase_db_hyrox psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/wellness_rls.sql`
Expected: `wellness RLS: all checks passed`. If the local stack is not running, note it in the report; the hosted check runs in Task 7.

- [x] **Step 5: Commit**

```bash
git add apps/hyrox/supabase/migrations/20261208000000_wellness.sql apps/hyrox/supabase/tests/wellness_rls.sql apps/hyrox/supabase/functions/wellness/index.ts apps/hyrox/supabase/config.jsonc
git commit -m "feat(wellness): wellness tables, RLS, morning cron tick and Edge Function" -- apps/hyrox/supabase/migrations/20261208000000_wellness.sql apps/hyrox/supabase/tests/wellness_rls.sql apps/hyrox/supabase/functions/wellness/index.ts apps/hyrox/supabase/config.jsonc
```

---

### Task 4: Python — Polar token in Supabase (+ move-token)

**Files:**
- Rewrite: `resilio/core/polar.py`
- Rewrite: `resilio/cli/commands/polar.py`
- Rewrite: `tests/unit/test_polar.py`

**Security flag:** `security`

**Does NOT cover:** fetching Polar data from the PC (retired; the cloud fetches).

- [x] **Step 1: Failing tests** — replace `tests/unit/test_polar.py`

```python
from datetime import datetime, timezone

import pytest
import yaml
from typer.testing import CliRunner

from resilio.cli import app
from resilio.core import polar

SECRET = "polar-client-secret-value"
TOKEN = "polar-access-token-value"


class FakeResponse:
    def __init__(self, status, payload=None):
        self.status_code = status
        self._payload = payload

    def json(self):
        if isinstance(self._payload, Exception):
            raise self._payload
        return self._payload


class FakeDB:
    def __init__(self):
        self.rows = {}

    def upsert(self, table, rows, on_conflict):
        assert table == "polar_tokens" and on_conflict == "athlete_id"
        for r in rows:
            self.rows[r["athlete_id"]] = dict(r)
        return len(rows)

    def select(self, table, params):
        aid = params["athlete_id"].removeprefix("eq.")
        cols = params["select"].split(",")
        r = self.rows.get(aid)
        return [{c: r.get(c) for c in cols}] if r else []


@pytest.fixture
def root(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    (tmp_path / "config").mkdir()
    (tmp_path / "config" / "secrets.local.yaml").write_text(
        yaml.safe_dump({"polar": {"client_id": "cid", "client_secret": SECRET}}), encoding="utf-8")
    monkeypatch.chdir(tmp_path)
    return tmp_path


@pytest.fixture
def store():
    return polar.SupabaseTokenStore(FakeDB(), "ath-1")


def _token_post(reg_status=200, body=None):
    def fake_post(url, timeout=None, **kwargs):
        if url == polar.TOKEN_URL:
            return FakeResponse(200, body if body is not None else {"access_token": TOKEN, "x_user_id": 42, "expires_in": 3600})
        return FakeResponse(reg_status, {})
    return fake_post


def test_authorization_url(root):
    url = polar.authorization_url()
    assert "client_id=cid" in url and "redirect_uri=http%3A%2F%2Flocalhost" in url and SECRET not in url


def test_exchange_registers_then_saves_to_supabase(root, monkeypatch, store):
    monkeypatch.setattr(polar.requests, "post", _token_post(409))
    out = polar.exchange_code("abc", store, now=datetime(2030, 1, 1, tzinfo=timezone.utc))
    assert out == {"user_id": "42", "registered": "existing", "expires_at": "2030-01-01T01:00:00+00:00"}
    row = store.db.rows["ath-1"]
    assert row["access_token"] == TOKEN and row["polar_user_id"] == "42"
    assert TOKEN not in str(out)
    assert not list((root / "config").glob("polar_token*"))


def test_registration_failure_saves_nothing(root, monkeypatch, store):
    monkeypatch.setattr(polar.requests, "post", _token_post(500))
    with pytest.raises(polar.PolarError) as err:
        polar.exchange_code("abc", store)
    assert "resilio polar auth url" in err.value.message
    assert store.db.rows == {}


def test_rejected_code_is_auth(root, monkeypatch, store):
    monkeypatch.setattr(polar.requests, "post", lambda url, timeout=None, **kw: FakeResponse(400, {}))
    with pytest.raises(polar.PolarError) as err:
        polar.exchange_code("bad", store)
    assert err.value.error_type == "auth"


def test_status_never_returns_token(root, monkeypatch, store):
    assert polar.token_status(store) == {"connected": False}
    monkeypatch.setattr(polar.requests, "post", _token_post(200))
    polar.exchange_code("abc", store, now=datetime(2030, 1, 1, tzinfo=timezone.utc))
    status = polar.token_status(store)
    assert status["connected"] is True and status["user_id"] == "42" and TOKEN not in str(status)


def test_move_legacy_token(root, store):
    legacy = root / "config" / "polar_token.local.yaml"
    legacy.write_text(yaml.safe_dump({"access_token": TOKEN, "user_id": "42", "obtained_at": "2026-12-07T18:30:17+00:00",
                                      "expires_in": 315359999}), encoding="utf-8")
    out = polar.move_legacy_token(store)
    assert out == {"moved": True, "user_id": "42"}
    assert store.db.rows["ath-1"]["access_token"] == TOKEN
    assert store.db.rows["ath-1"]["expires_at"].startswith("2036-12-0")
    assert not legacy.exists()


def test_move_without_legacy_file_is_config(root, store):
    with pytest.raises(polar.PolarError) as err:
        polar.move_legacy_token(store)
    assert err.value.error_type == "config"


def test_bad_secrets_yaml_does_not_echo(root):
    (root / "config" / "secrets.local.yaml").write_text("polar:\n  client_secret: SUPERSECRET: bad\n", encoding="utf-8")
    with pytest.raises(polar.PolarError) as err:
        polar.authorization_url()
    assert "SUPERSECRET" not in str(err.value)


def test_cli_status_uses_supabase(root, monkeypatch, store):
    monkeypatch.setattr("resilio.cli.commands.polar._store", lambda: store)
    result = CliRunner().invoke(app, ["polar", "auth", "status"])
    assert result.exit_code == 0 and '"connected": false' in result.stdout


def test_cli_exchange_error_has_no_secret(root, monkeypatch, store):
    monkeypatch.setattr("resilio.cli.commands.polar._store", lambda: store)
    monkeypatch.setattr(polar.requests, "post", lambda url, timeout=None, **kw: FakeResponse(400, {}))
    result = CliRunner().invoke(app, ["polar", "auth", "exchange", "--code", "x"])
    assert result.exit_code != 0 and '"error_type": "auth"' in result.stdout and SECRET not in result.stdout
```

- [x] **Step 2: Run to verify failure**

Run: `poetry run pytest tests/unit/test_polar.py -q`
Expected: FAIL — `polar.SupabaseTokenStore` missing

- [x] **Step 3: Implement** — keep from the current `resilio/core/polar.py` unchanged: the constants (`AUTH_URL`, `TOKEN_URL`, `API_URL`, `REDIRECT_URI`, `MEMBER_ID`, `TIMEOUT`, `RECONNECT`), `PolarError`, `client_credentials` (with its YAML / non-mapping guards), `authorization_url`, `_headers`, `_json`, `_post`. Delete `_token_path`, `_save_token`, `load_token`, `get`. Update the module docstring to: `"""Polar AccessLink OAuth. The token lives in Supabase (public.polar_tokens, service role only), read by the `wellness` Edge Function. Error messages never contain the token or the client secret."""`. Add:

```python
from typing import Any, Protocol

LEGACY_TOKEN_FILE = "polar_token.local.yaml"


class TokenStore(Protocol):
    def save(self, record: dict) -> None: ...
    def load(self) -> Optional[dict]: ...


class SupabaseTokenStore:
    """public.polar_tokens through the service-role REST client (resilio.core.applink.client.SupabaseRest)."""

    def __init__(self, db: Any, athlete_id: str) -> None:
        self.db = db
        self.athlete_id = athlete_id

    def save(self, record: dict) -> None:
        self.db.upsert(
            "polar_tokens",
            [{
                "athlete_id": self.athlete_id,
                "access_token": record["access_token"],
                "polar_user_id": record["user_id"],
                "obtained_at": record["obtained_at"],
                "expires_at": record.get("expires_at"),
            }],
            on_conflict="athlete_id",
        )

    def load(self) -> Optional[dict]:
        rows = self.db.select("polar_tokens", {"select": "polar_user_id,obtained_at,expires_at", "athlete_id": f"eq.{self.athlete_id}"})
        return rows[0] if rows else None


def _expires_at(obtained: datetime, expires_in: Any) -> Optional[str]:
    return (obtained + timedelta(seconds=expires_in)).isoformat() if isinstance(expires_in, (int, float)) else None


def _save(store: TokenStore, record: dict) -> None:
    try:
        store.save(record)
    except Exception as exc:  # AppLinkError or network: never echo the token
        raise PolarError("config", f"Couldn't save the Polar token to Supabase ({type(exc).__name__}).") from None


def exchange_code(code: str, store: TokenStore, now: Optional[datetime] = None) -> dict:
    client_id, client_secret = client_credentials()
    response = _post(
        TOKEN_URL,
        auth=(client_id, client_secret),
        data={"grant_type": "authorization_code", "code": code, "redirect_uri": REDIRECT_URI},
        headers={"Accept": "application/json"},
    )
    if response.status_code in (400, 401, 403):
        raise PolarError("auth", f"Polar rejected the code. {RECONNECT}")
    if response.status_code != 200:
        raise PolarError("network", f"Polar returned {response.status_code} for the token request.")
    body = _json(response)
    if not isinstance(body, dict):
        raise PolarError("schema", "Polar's token response is not a JSON object.")
    token = body.get("access_token")
    user_id = body.get("x_user_id")
    if not token or user_id is None:
        raise PolarError("schema", "Polar's token response has no access token or user id.")
    registration = _post(f"{API_URL}/users", json={"member-id": MEMBER_ID}, headers=_headers(token))
    if registration.status_code in (200, 201):
        registered = "new"
    elif registration.status_code == 409:
        registered = "existing"
    elif registration.status_code in (401, 403):
        raise PolarError("auth", f"Polar refused the user registration. {RECONNECT}")
    else:
        raise PolarError("network", f"Polar returned {registration.status_code} when registering the user. {RECONNECT}")
    obtained = now or datetime.now(timezone.utc)
    record = {"access_token": token, "user_id": str(user_id), "obtained_at": obtained.isoformat(),
              "expires_at": _expires_at(obtained, body.get("expires_in"))}
    _save(store, record)
    return {"user_id": record["user_id"], "registered": registered, "expires_at": record["expires_at"]}


def token_status(store: TokenStore) -> dict:
    try:
        row = store.load()
    except Exception as exc:
        raise PolarError("config", f"Couldn't read the Polar connection from Supabase ({type(exc).__name__}).") from None
    if not row:
        return {"connected": False}
    return {"connected": True, "user_id": row.get("polar_user_id"), "obtained_at": row.get("obtained_at"),
            "expires_at": row.get("expires_at")}


def move_legacy_token(store: TokenStore) -> dict:
    """One-time: config/polar_token.local.yaml (slice 1) → Supabase, then delete the file."""
    path = _config_dir() / LEGACY_TOKEN_FILE
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None
    except yaml.YAMLError:
        raise PolarError("config", f"config/{LEGACY_TOKEN_FILE} is not valid YAML.") from None
    if not isinstance(data, dict) or not data.get("access_token") or not data.get("user_id"):
        raise PolarError("config", f"No local Polar token to move (config/{LEGACY_TOKEN_FILE}).")
    obtained_text = str(data.get("obtained_at") or datetime.now(timezone.utc).isoformat())
    record = {"access_token": data["access_token"], "user_id": str(data["user_id"]), "obtained_at": obtained_text,
              "expires_at": _expires_at(datetime.fromisoformat(obtained_text), data.get("expires_in"))}
    _save(store, record)
    path.unlink()
    return {"moved": True, "user_id": record["user_id"]}
```

(`_config_dir` stays as is; add `timedelta` to the datetime import.)

`resilio/cli/commands/polar.py` — keep `_emit`; replace commands:

```python
def _store() -> polar.SupabaseTokenStore:
    from resilio.core.applink.client import AppLinkError, connect
    try:
        db, athlete_id = connect()
    except AppLinkError as exc:
        raise PolarError("config", f"HYROX app link not configured ({exc.kind}).") from None
    return polar.SupabaseTokenStore(db, athlete_id)


@auth_app.command("url")
def url_command() -> None:
    """Print the Polar authorization URL."""
    _emit("Open the URL, approve, then copy the code from the localhost address bar.",
          lambda: {"url": polar.authorization_url(), "redirect_uri": polar.REDIRECT_URI,
                   "next": "resilio polar auth exchange --code CODE"})


@auth_app.command("exchange")
def exchange_command(code: str = typer.Option(..., "--code", help="Code from the redirect URL")) -> None:
    """Exchange the code, register the Polar user, store the token in Supabase."""
    _emit("Polar connected.", lambda: polar.exchange_code(code, _store()))


@auth_app.command("status")
def status_command() -> None:
    """Show whether Polar is connected (never prints the token)."""
    _emit("Polar connection status.", lambda: polar.token_status(_store()))


@auth_app.command("move-token")
def move_token_command() -> None:
    """One-time: move the slice-1 local token file into Supabase."""
    _emit("Polar token moved to Supabase.", lambda: polar.move_legacy_token(_store()))
```

- [x] **Step 4: Run to verify pass**

Run: `poetry run pytest tests/unit/test_polar.py -q`
Expected: PASS (11 tests). `tests/unit/test_wellness_sync.py` may now fail on `polar.get` imports — Task 6 rewrites it; do not fix it here.

- [x] **Step 5: Commit**

```bash
git add resilio/core/polar.py resilio/cli/commands/polar.py tests/unit/test_polar.py
git commit -m "feat(polar): token stored in Supabase polar_tokens; move-token for the local file" -- resilio/core/polar.py resilio/cli/commands/polar.py tests/unit/test_polar.py
```

---

### Task 5: Python — cloud mirror, push-history, function call

**Files:**
- Create: `resilio/core/wellness_cloud.py`
- Modify: `resilio/core/wellness_store.py` (add `replace_source`, `write_state`)
- Test: `tests/unit/test_wellness_cloud.py`

**Security flag:** `security` (service-role key used for the function call; never printed)

**Does NOT cover:** resolving (cloud only); deleting cloud rows.

- [x] **Step 1: Failing tests** — `tests/unit/test_wellness_cloud.py`

```python
from datetime import datetime, timezone

import pytest
import yaml

from resilio.core import wellness_cloud as cloud
from resilio.core import wellness_store as store
from resilio.dashboard import loaders

NOW = datetime(2030, 1, 10, 12, tzinfo=timezone.utc)
KEY = "service-role-secret"


class FakeDB:
    def __init__(self, raw=None, days=None, state=None):
        self.tables = {"wellness_raw": raw or [], "wellness_days": days or [], "wellness_sync_state": state or []}
        self.upserts = []

    def select(self, table, params):
        assert params["athlete_id"] == "eq.ath-1"
        return [dict(r) for r in self.tables[table]]

    def upsert(self, table, rows, on_conflict):
        self.upserts.append((table, on_conflict, rows))
        return len(rows)


RAW = [
    {"source": "polar", "day": "2030-01-09", "grp": "nightly_recharge", "vals": {"hrv": 60},
     "provider_id": "recharge:2030-01-09", "device": None, "fetched_at": "2030-01-10T05:00:00+00:00"},
    {"source": "intervals", "day": "2030-01-09", "grp": "wellness", "vals": {"restingHR": 55},
     "provider_id": None, "device": None, "fetched_at": "2030-01-10T05:00:00+00:00"},
]
DAYS = [{"day": "2030-01-09", "vals": {"hrv": 60, "restingHR": 55}, "src": {"hrv": "polar", "restingHR": "intervals"},
         "rejected": {}, "resolved_at": "2030-01-10T05:00:00+00:00"}]
STATE = [{"source": "polar", "last_attempt_at": "2030-01-10T05:00:00+00:00", "last_success_at": "2030-01-10T05:00:00+00:00", "last_error": None},
         {"source": "intervals", "last_attempt_at": "2030-01-10T05:00:00+00:00", "last_success_at": "2030-01-10T05:00:00+00:00", "last_error": None}]


@pytest.fixture
def root(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    return tmp_path


def _y(p):
    return yaml.safe_load(p.read_text(encoding="utf-8"))


def test_mirror_writes_slice1_format(root):
    out = cloud.mirror(FakeDB(RAW, DAYS, STATE), "ath-1", now=NOW)
    assert out["ok"] and out["resolved_days"] == 1 and out["warnings"] == []
    assert out["sources"]["polar"] == {"ok": True, "message": None, "last_success_at": "2030-01-10T05:00:00+00:00"}
    raw = _y(root / "data/wellness/sources/polar/2030-01.yaml")["days"]["2030-01-09"]["nightly_recharge"]
    assert raw == {"id": "recharge:2030-01-09", "fetched_at": "2030-01-10T05:00:00+00:00", "values": {"hrv": 60}}
    view = _y(root / "data/wellness/2030-01.yaml")
    assert view["view"] == "resolved"
    assert view["days"]["2030-01-09"] == {"hrv": 60, "restingHR": 55, "_src": {"hrv": "polar", "restingHR": "intervals"}}
    assert loaders.load_wellness_series("hrv") == [(datetime(2030, 1, 9).date(), 60.0)]
    state = loaders.load_wellness_state()
    assert state["last_sync_at"] == "2030-01-10T05:00:00+00:00"
    assert state["sources"]["intervals"]["last_success_at"] == "2030-01-10T05:00:00+00:00"


def test_mirror_keeps_rejected(root):
    days = [{**DAYS[0], "rejected": {"restingHR": [{"value": 123, "source": "intervals", "reason": "outside 30-100"}]}}]
    cloud.mirror(FakeDB(RAW, days, STATE), "ath-1", now=NOW)
    assert _y(root / "data/wellness/2030-01.yaml")["days"]["2030-01-09"]["_rejected"]["restingHR"][0]["value"] == 123


def test_mirror_refuses_to_drop_local_days(root):
    store.upsert_source("intervals", {"2029-12-01": {"wellness": {"fetched_at": None, "values": {"hrv": 70.0}}}})
    with pytest.raises(cloud.MirrorRefused) as err:
        cloud.mirror(FakeDB(RAW, DAYS, STATE), "ath-1", now=NOW)
    assert "push-history" in str(err.value)
    assert (root / "data/wellness/sources/intervals/2029-12.yaml").exists()


def test_stale_and_error_warnings(root):
    old = [{**STATE[0], "last_success_at": "2030-01-08T05:00:00+00:00", "last_error": "auth: Polar token rejected"},
           {**STATE[1], "last_success_at": None}]
    out = cloud.mirror(FakeDB(RAW, DAYS, old), "ath-1", now=NOW)
    assert out["sources"]["polar"]["ok"] is False
    assert any("polar" in w and "55 h" in w for w in out["warnings"])
    assert any("intervals" in w and "no successful cloud sync" in w for w in out["warnings"])


def test_push_history_uploads_local_raw(root):
    store.upsert_source("polar", {"2030-01-09": {"sleep": {"id": "sleep:2030-01-09", "fetched_at": "t", "device": "D1", "values": {"sleepSecs": 25000}}}})
    store.upsert_source("intervals", {"2029-12-01": {"wellness": {"fetched_at": None, "values": {"hrv": 70.0}}}})
    db = FakeDB()
    n = cloud.upload_history(db, "ath-1")
    assert n == 2
    table, conflict, rows = db.upserts[0]
    assert table == "wellness_raw" and conflict == "athlete_id,source,day,grp"
    assert {"athlete_id": "ath-1", "source": "polar", "day": "2030-01-09", "grp": "sleep", "vals": {"sleepSecs": 25000},
            "provider_id": "sleep:2030-01-09", "device": "D1", "fetched_at": "t"} in rows


def test_call_function_never_leaks_key(root):
    class FakeHttp:
        def __init__(self):
            self.seen = None

        def post(self, url, headers=None, json=None, timeout=None):
            self.seen = (url, headers, json)

            class R:
                status_code = 500
                def json(self):
                    return {"error": "boom"}
            return R()

    http = FakeHttp()
    cfg = cloud.AppLinkConfig(url="https://x.supabase.co", service_key=KEY, athlete_email="a@b")
    with pytest.raises(cloud.AppLinkError) as err:
        cloud.call_function(cfg, {"rebuild": "all", "athlete_id": "ath-1"}, http=http)
    assert http.seen[0] == "https://x.supabase.co/functions/v1/wellness"
    assert http.seen[1]["Authorization"] == f"Bearer {KEY}"
    assert KEY not in str(err.value)
```

- [x] **Step 2: Run to verify failure**

Run: `poetry run pytest tests/unit/test_wellness_cloud.py -q`
Expected: FAIL — `No module named 'resilio.core.wellness_cloud'`

- [x] **Step 3: Implement** — add to `resilio/core/wellness_store.py`:

```python
def replace_source(source: str, days: dict[str, dict]) -> None:
    """Rewrite a source's month files from a complete set of days (the cloud mirror)."""
    months = _by_month(days)
    folder = source_dir(source)
    if folder.exists():
        for path in folder.glob("[0-9]*.yaml"):
            if path.stem not in months:
                path.unlink()
    for month, rows in months.items():
        _dump(folder / f"{month}.yaml", {"source": source, "days": rows})


def write_state(state: dict) -> None:
    _dump(wellness_dir() / "sync_state.yaml", state)
```

Create `resilio/core/wellness_cloud.py`:

```python
"""Coach side of the cloud wellness (spec 2026-12-07-app-wellness-cloud-design.md).

The `wellness` Edge Function fetches Polar + Intervals.icu and resolves. This module only copies Supabase
into data/wellness/ (slice-1 file format) and uploads the local history once. It never fetches a
provider and never resolves. The service-role key is never printed.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

import httpx

from resilio.core import wellness_store as store
from resilio.core.applink.client import AppLinkConfig, AppLinkError

SOURCES = ("polar", "intervals")
GROUPS = ("sleep", "nightly_recharge", "activity", "wellness")
RAW_CONFLICT = "athlete_id,source,day,grp"
STALE_HOURS = 36

__all__ = ["AppLinkConfig", "AppLinkError", "MirrorRefused", "call_function", "mirror", "upload_history"]


class MirrorRefused(Exception):
    """The cloud lacks days the local copy has: mirroring would lose them."""


def _select(db: Any, table: str, athlete_id: str) -> list[dict]:
    return db.select(table, {"select": "*", "athlete_id": f"eq.{athlete_id}"})


def _raw_to_local(rows: list[dict]) -> dict[str, dict[str, dict]]:
    out: dict[str, dict[str, dict]] = {s: {} for s in SOURCES}
    for r in rows:
        rec: dict[str, Any] = {"fetched_at": r.get("fetched_at"), "values": r.get("vals") or {}}
        if r.get("provider_id"):
            rec["id"] = r["provider_id"]
        if r.get("device"):
            rec["device"] = r["device"]
        out.setdefault(r["source"], {}).setdefault(str(r["day"]), {})[r["grp"]] = rec
    return out


def _days_to_local(rows: list[dict]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for r in rows:
        row = dict(r.get("vals") or {})
        if r.get("src"):
            row["_src"] = r["src"]
        if r.get("rejected"):
            row["_rejected"] = r["rejected"]
        if row:
            out[str(r["day"])] = row
    return out


def _warnings(state: list[dict], now: datetime) -> list[str]:
    out: list[str] = []
    by = {r["source"]: r for r in state}
    for s in SOURCES:
        last = (by.get(s) or {}).get("last_success_at")
        if not last:
            out.append(f"{s}: no successful cloud sync yet.")
            continue
        hours = int((now - datetime.fromisoformat(str(last))).total_seconds() // 3600)
        if hours > STALE_HOURS:
            out.append(f"{s}: last cloud sync {hours} h ago; the morning schedule may be broken.")
    return out


def mirror(db: Any, athlete_id: str, now: Optional[datetime] = None) -> dict:
    now = now or datetime.now(timezone.utc)
    store.migrate_legacy()
    raw = _raw_to_local(_select(db, "wellness_raw", athlete_id))
    for s in SOURCES:
        missing = set(store.read_source(s)) - set(raw.get(s, {}))
        if missing:
            raise MirrorRefused(
                f"The cloud has no {s} data for {len(missing)} local day(s) (e.g. {min(missing)}); "
                "run `resilio wellness push-history` first."
            )
    days = _days_to_local(_select(db, "wellness_days", athlete_id))
    state = _select(db, "wellness_sync_state", athlete_id)
    for s in SOURCES:
        store.replace_source(s, raw.get(s, {}))
    store.write_resolved(days)
    by = {r["source"]: r for r in state}
    successes = [str(r["last_success_at"]) for r in state if r.get("last_success_at")]
    store.write_state({
        "last_sync_at": max(successes) if successes else None,
        "mirrored_at": now.isoformat(),
        "sources": {s: {k: (by.get(s) or {}).get(k) for k in ("last_attempt_at", "last_success_at", "last_error")} for s in SOURCES},
    })
    return {
        "ok": True,
        "sources": {s: {"ok": bool(by.get(s)) and not (by.get(s) or {}).get("last_error"),
                        "message": (by.get(s) or {}).get("last_error"),
                        "last_success_at": (by.get(s) or {}).get("last_success_at")} for s in SOURCES},
        "resolved_days": len(days),
        "warnings": _warnings(state, now),
    }


def upload_history(db: Any, athlete_id: str) -> int:
    rows: list[dict] = []
    for s in SOURCES:
        for day, groups in store.read_source(s).items():
            for grp, rec in (groups or {}).items():
                if grp not in GROUPS or not isinstance(rec, dict):
                    continue
                rows.append({"athlete_id": athlete_id, "source": s, "day": day, "grp": grp,
                             "vals": rec.get("values") or {}, "provider_id": rec.get("id"),
                             "device": rec.get("device"), "fetched_at": rec.get("fetched_at")})
    if rows:
        db.upsert("wellness_raw", rows, on_conflict=RAW_CONFLICT)
    return len(rows)


def call_function(cfg: AppLinkConfig, body: dict, http: Any = None) -> dict:
    client = http or httpx
    try:
        resp = client.post(
            f"{cfg.url}/functions/v1/wellness",
            headers={"Authorization": f"Bearer {cfg.service_key}", "Content-Type": "application/json"},
            json=body,
            timeout=180,
        )
    except httpx.HTTPError:
        raise AppLinkError("network", "Couldn't reach the wellness function.") from None
    if resp.status_code != 200:
        raise AppLinkError("api_error", f"The wellness function returned {resp.status_code}.")
    return resp.json()
```

- [x] **Step 4: Run to verify pass**

Run: `poetry run pytest tests/unit/test_wellness_cloud.py tests/unit/test_wellness_store.py -q`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add resilio/core/wellness_cloud.py resilio/core/wellness_store.py tests/unit/test_wellness_cloud.py
git commit -m "feat(wellness): mirror cloud wellness into data/wellness, upload history" -- resilio/core/wellness_cloud.py resilio/core/wellness_store.py tests/unit/test_wellness_cloud.py
```

---

### Task 6: Python — `wellness sync` = mirror, `wellness push-history`

**Files:**
- Rewrite: `resilio/core/wellness_sync.py`
- Rewrite: `resilio/cli/commands/wellness.py`
- Rewrite: `tests/unit/test_wellness_sync.py`

**Security flag:** `none`

**Does NOT cover:** the old local fetch/resolve path (removed in Task 9).

- [x] **Step 1: Failing tests** — replace `tests/unit/test_wellness_sync.py`

```python
import pytest
from typer.testing import CliRunner

from resilio.cli import app
from resilio.core import wellness_cloud, wellness_sync
from resilio.core.applink.client import AppLinkError


@pytest.fixture
def root(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.chdir(tmp_path)
    return tmp_path


def test_sync_ok_envelope(root, monkeypatch):
    monkeypatch.setattr(wellness_sync, "connect", lambda: ("db", "ath-1"))
    monkeypatch.setattr(wellness_cloud, "mirror", lambda db, aid, now=None: {"ok": True, "sources": {}, "resolved_days": 3, "warnings": []})
    result = CliRunner().invoke(app, ["wellness", "sync"])
    assert result.exit_code == 0 and '"resolved_days": 3' in result.stdout


def test_sync_not_configured(root, monkeypatch):
    def boom():
        raise AppLinkError("config", "Missing hyrox_app.service_role_key in config/secrets.local.yaml")
    monkeypatch.setattr(wellness_sync, "connect", boom)
    report = wellness_sync.sync_all()
    assert report["ok"] is False and report["error_type"] == "config"
    result = CliRunner().invoke(app, ["wellness", "sync"])
    assert result.exit_code != 0 and '"error_type": "config"' in result.stdout


def test_sync_refused_is_reported(root, monkeypatch):
    monkeypatch.setattr(wellness_sync, "connect", lambda: ("db", "ath-1"))

    def refuse(db, aid, now=None):
        raise wellness_cloud.MirrorRefused("run `resilio wellness push-history` first.")
    monkeypatch.setattr(wellness_cloud, "mirror", refuse)
    report = wellness_sync.sync_all()
    assert report == {"ok": False, "error_type": "refused", "message": "run `resilio wellness push-history` first.",
                      "sources": {}, "warnings": []}


def test_push_history_uploads_then_rebuilds(root, monkeypatch):
    calls = []
    monkeypatch.setattr(wellness_sync, "connect", lambda: ("db", "ath-1"))
    monkeypatch.setattr(wellness_sync, "load_app_config", lambda: "cfg")
    monkeypatch.setattr(wellness_cloud, "upload_history", lambda db, aid: calls.append(("upload", aid)) or 7)
    monkeypatch.setattr(wellness_cloud, "call_function", lambda cfg, body: calls.append(("fn", body)) or {"resolved_days": 5})
    result = CliRunner().invoke(app, ["wellness", "push-history"])
    assert result.exit_code == 0
    assert calls == [("upload", "ath-1"), ("fn", {"rebuild": "all", "athlete_id": "ath-1"})]
    assert '"raw_rows": 7' in result.stdout and '"resolved_days": 5' in result.stdout
```

- [x] **Step 2: Run to verify failure**

Run: `poetry run pytest tests/unit/test_wellness_sync.py -q`
Expected: FAIL (`wellness_sync.connect` missing / old behaviour)

- [x] **Step 3: Implement** — `resilio/core/wellness_sync.py`

```python
"""resilio wellness sync: copy the cloud wellness (Supabase, filled by the `wellness` Edge Function)
into data/wellness/. push-history: upload the local history once, then ask the function to rebuild."""
from __future__ import annotations

from datetime import datetime
from typing import Optional

from resilio.core import wellness_cloud
from resilio.core.applink.client import AppLinkError, connect, load_app_config


def _fail(error_type: str, message: str) -> dict:
    return {"ok": False, "error_type": error_type, "message": message, "sources": {}, "warnings": []}


def sync_all(now: Optional[datetime] = None) -> dict:
    try:
        db, athlete_id = connect()
        return wellness_cloud.mirror(db, athlete_id, now=now)
    except AppLinkError as exc:
        return _fail(exc.kind, exc.message)
    except wellness_cloud.MirrorRefused as exc:
        return _fail("refused", str(exc))


def push_history() -> dict:
    db, athlete_id = connect()
    rows = wellness_cloud.upload_history(db, athlete_id)
    result = wellness_cloud.call_function(load_app_config(), {"rebuild": "all", "athlete_id": athlete_id})
    return {"raw_rows": rows, "resolved_days": (result or {}).get("resolved_days")}
```

`resilio/cli/commands/wellness.py`:

```python
"""resilio wellness - copy the cloud wellness (Polar + Intervals.icu, via Supabase) into data/wellness/."""
from __future__ import annotations

import typer

from resilio.cli.errors import get_exit_code_from_envelope
from resilio.cli.output import create_error_envelope, create_success_envelope, output_json
from resilio.core.applink.client import AppLinkError
from resilio.core.wellness_sync import push_history, sync_all

app = typer.Typer(help="Wellness: cloud copy (Polar primary + Intervals.icu)")


@app.command("sync")
def sync_command() -> None:
    """Copy wellness from Supabase into data/wellness/ (the cloud function fetches the providers)."""
    report = sync_all()
    if report["ok"]:
        envelope = create_success_envelope(f"Wellness copied from the cloud: {report['resolved_days']} days.", report)
    else:
        envelope = create_error_envelope(report["error_type"], f"Wellness sync failed: {report['message']}", report)
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))


@app.command("push-history")
def push_history_command() -> None:
    """One-time: upload data/wellness/sources/ to the cloud and rebuild every day there."""
    try:
        data = push_history()
        envelope = create_success_envelope(f"Uploaded {data['raw_rows']} raw rows; cloud rebuilt.", data)
    except AppLinkError as exc:
        envelope = create_error_envelope(exc.kind, exc.message)
    output_json(envelope)
    raise typer.Exit(code=get_exit_code_from_envelope(envelope))
```

Also change the `wellness` help in `resilio/cli/__init__.py` to `"Wellness: cloud copy (Polar + Intervals.icu)"`. The weekly gate is unchanged (it reads `ok`, `sources[*].ok/message`, `warnings`).

- [x] **Step 4: Run to verify pass**

Run: `poetry run pytest tests/unit/test_wellness_sync.py tests/unit/test_wellness_cloud.py tests/unit/test_weekly_automation_app.py -q`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add resilio/core/wellness_sync.py resilio/cli/commands/wellness.py resilio/cli/__init__.py tests/unit/test_wellness_sync.py
git commit -m "feat(wellness): wellness sync mirrors the cloud; push-history uploads and rebuilds" -- resilio/core/wellness_sync.py resilio/cli/commands/wellness.py resilio/cli/__init__.py tests/unit/test_wellness_sync.py
```

---

### Task 7: 🧑 Deploy (production) — migration, secrets, function, schedule

**Files:** none (production actions). Do NOT run `resilio wellness sync` with the new code before Task 8 passes.

**Security flag:** `security`

- [x] **Step 1 🧑: Apply the migration** (from `apps/hyrox`; the CLI is linked to the project already if earlier migrations were pushed this way; otherwise `npx supabase link` first)

```
! cd apps/hyrox && npx supabase db push
```
Expected: `20261208000000_wellness.sql` applied.

- [x] **Step 2 🧑: Vault secrets** — Supabase dashboard → SQL editor (generate the secret with `openssl rand -hex 32` in your own terminal, never in this chat):

```sql
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/wellness', 'wellness_function_url');
select vault.create_secret('<the random hex>', 'wellness_cron_secret');
```

- [x] **Step 3 🧑: Function secrets** (same random hex; Intervals.icu values from your environment variables)

```
! cd apps/hyrox && npx supabase secrets set WELLNESS_CRON_SECRET=<random hex> INTERVALS_ICU_API_KEY=<key> INTERVALS_ICU_ATHLETE_ID=<id>
```

- [x] **Step 4: Deploy** (Claude may run this with the athlete's OK)

Run: `cd apps/hyrox && npx supabase functions deploy wellness --no-verify-jwt`
Expected: `Deployed Functions on project ...: wellness`.

- [x] **Step 5: Move the token + upload history + first run** (Claude runs)

Run: `poetry run resilio polar auth move-token` → `"moved": true`; `poetry run resilio polar auth status` → `"connected": true`;
`poetry run resilio wellness push-history` → `raw_rows` ≈ 500+, `resolved_days` ≈ 190.

- [ ] **Step 6 🧑: Hosted RLS check** (optional, needs the DB URL from the dashboard): run `supabase/tests/wellness_rls.sql` with the hosted command from the header of `rls_smoke.sql`. Expected: `wellness RLS: all checks passed`.

- [x] **Step 7: Cron check** (verified 2026-12-14: both sources succeeded at 09:00 UTC on Dec 13 and 14) — next morning (or trigger once in the SQL editor: `select public.wellness_cron_tick();`), then in the SQL editor: `select source, last_success_at, last_error from public.wellness_sync_state;` → both sources with a fresh `last_success_at`.

---

### Task 8: Parity gate, then switch

**Files:**
- Create: `scripts/wellness_parity.py`

**Security flag:** `none`

**Does NOT cover:** days on or after the local snapshot's last sync day (they can legitimately differ: fresher cloud data).

- [x] **Step 1: Write the parity script**

```python
"""Rollout gate (spec 2026-12-07-app-wellness-cloud-design.md): cloud wellness_days vs local resolved view.

Compares every local day before the local snapshot's last sync day, field by field (numbers compared as
floats, `_src` exactly). Prints differences; exit 1 when any. Read-only."""
from __future__ import annotations

import sys
from datetime import date

import yaml

from resilio.core.applink.client import connect
from resilio.core.config import get_repo_root


def main() -> int:
    root = get_repo_root() / "data" / "wellness"
    state = yaml.safe_load((root / "sync_state.yaml").read_text(encoding="utf-8")) or {}
    cutoff = str(state.get("last_sync_at") or date.today().isoformat())[:10]
    local: dict[str, dict] = {}
    for path in sorted(root.glob("[0-9]*.yaml")):
        local.update({str(k): v for k, v in ((yaml.safe_load(path.read_text(encoding="utf-8")) or {}).get("days") or {}).items()})
    db, athlete_id = connect()
    cloud = {str(r["day"]): r for r in db.select("wellness_days", {"select": "day,vals,src", "athlete_id": f"eq.{athlete_id}"})}
    diffs = []
    for day, row in sorted(local.items()):
        if day >= cutoff:
            continue
        vals = {k: v for k, v in row.items() if not k.startswith("_")}
        c = cloud.get(day)
        if c is None:
            diffs.append(f"{day}: missing in cloud")
            continue
        if set(vals) != set(c["vals"]) or any(float(vals[k]) != float(c["vals"][k]) for k in vals):
            diffs.append(f"{day}: vals local={vals} cloud={c['vals']}")
        if (row.get("_src") or {}) != (c.get("src") or {}):
            diffs.append(f"{day}: src local={row.get('_src')} cloud={c.get('src')}")
    checked = sum(1 for d in local if d < cutoff)
    print(f"checked {checked} days before {cutoff}; {len(diffs)} difference(s)")
    for line in diffs[:50]:
        print(line)
    return 1 if diffs else 0


if __name__ == "__main__":
    sys.exit(main())
```

- [x] **Step 2: Run the gate (after Task 7 step 5)**

Run: `poetry run python scripts/wellness_parity.py`
Expected: `checked ~187 days before 2026-12-0X; 0 difference(s)`. Any difference → stop, report to the athlete, do not run Step 3.

- [x] **Step 3: Switch** — first mirror with the new code:

Run: `poetry run resilio wellness sync`
Expected: `"ok": true`, no `refused`; `data/wellness/sources/{polar,intervals}` and the resolved months present; dashboard loaders read values (`poetry run python -c "from resilio.dashboard import loaders; print(loaders.load_wellness_series('hrv')[-1])"`).

- [x] **Step 4: Commit**

```bash
git add scripts/wellness_parity.py
git commit -m "chore(wellness): parity gate between cloud wellness_days and the local view" -- scripts/wellness_parity.py
```

---

### Task 9: Retire the PC-side fetch/resolve + docs

**Files:**
- Delete: `resilio/core/polar_wellness.py`, `resilio/core/wellness_resolve.py`, `resilio/core/intervals.py`, `tests/unit/test_polar_wellness.py`, `tests/unit/test_wellness_resolve.py`, `tests/unit/test_intervals.py`, `tests/fixtures/polar/`
- Modify: `config/settings.yaml` (remove the `wellness:` block and its comment), `CLAUDE.md`, `docs/coaching/cli/cli_wellness.md`

**Security flag:** `none`

- [x] **Step 1: Find remaining users**

Run: `grep -rnE "polar_wellness|wellness_resolve|core\.intervals|core import intervals|from resilio.core.intervals" resilio scripts tests --include=*.py`
Expected after deletion: no hits (fix any import left, e.g. in `resilio/dashboard/read_model.py` labels only mention "Intervals.icu" text — leave text).

- [x] **Step 2: Delete and clean**

```bash
git rm -q resilio/core/polar_wellness.py resilio/core/wellness_resolve.py resilio/core/intervals.py tests/unit/test_polar_wellness.py tests/unit/test_wellness_resolve.py tests/unit/test_intervals.py
git rm -rq tests/fixtures/polar
```
Remove from `config/settings.yaml` the block starting with `# Wellness (resilio wellness sync): which source wins per field` through `  source_priority: {}`.

- [x] **Step 3: Docs**
  - `docs/coaching/cli/cli_wellness.md`: rewrite the intro: the `wellness` Edge Function (Supabase) fetches Polar + Intervals.icu on app open and at 05/07/09 UTC and resolves; `resilio wellness sync` copies it to `data/wellness/`; `resilio wellness push-history` (one-time); `resilio polar auth url / exchange / status / move-token` (token in Supabase `polar_tokens`); priority and bounds live in `apps/hyrox/supabase/functions/_shared/wellness.ts`; Intervals.icu key is a function secret (local `INTERVALS_ICU_*` env vars are no longer needed); a 36 h warning flags a broken schedule. Remove the `wellness rebuild` row.
  - `CLAUDE.md`: in the Automation Precheck bullet change `` `resilio wellness sync` (Polar + Intervals.icu; ...) `` to `` `resilio wellness sync` (copy of the cloud wellness — Polar + Intervals.icu fetched by the `wellness` Edge Function; failures, a stale > 36 h cloud sync and a stale Polar are notes, never a stop) ``; in the HYROX app section add one line: `` Wellness: `wellness` Edge Function → `wellness_raw` / `wellness_days` / `wellness_sync_state` (read-only for the app); `resilio wellness sync` mirrors them. `` Keep CRLF line endings (bytes-level edit).

- [x] **Step 4: Full verification**

Run: `poetry run pytest -q --ignore=tests/e2e -p no:cacheprovider --timeout=120` (~17 min) and `cd apps/hyrox && npx vitest run`
Expected: all pass (no new failures vs main).

- [x] **Step 5: Commit**

```bash
git add -A resilio tests config/settings.yaml CLAUDE.md docs/coaching/cli/cli_wellness.md
git commit -m "refactor(wellness): retire PC-side Polar/Intervals fetch and Python resolver; docs"
```

---

## Rollback

- Before Task 8 step 3: nothing local changed; `main` still works. Drop the cron with `select cron.unschedule('wellness-morning');` if needed.
- After the switch: `git switch main` restores slice 1 (local fetch with the local token — move-token deleted it, so run `resilio polar auth url/exchange` again on `main`), and the pre-migration backup stays at `C:/Users/simon/resilio-plus-backups/wellness-2026-12-07`.
