# Exercise bank — Part 2: the app (bank cache, exercise picker, muscles from the bank) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-optimized:subagent-driven-development (recommended) or superpowers-optimized:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The BASE app reads the exercise bank (offline too); "+ Add exercise" and "⇄ Replace" open one picker (done before / bank / custom); Progress muscle sets come from the bank.
**Architecture:** Pure logic in `src/lib/bank.ts` (name normalising identical to the coach's `norm_name`, name index, picker options, exact pick) and `src/lib/bankdata.ts` (fetch + localStorage cache). `src/state/useBank.ts` = cache first, one refresh per app run. `buildLastIndex` resolves past custom names to bank ids; `addExercise` / `replaceExercise` take a picked `{title, template_id}`. `ExercisePicker` (Sheet2) replaces the inline AddForm and the datalist. `muscles.json` is retired.
**Tech Stack:** React 19 + TypeScript, Vite, vitest (node env, stubbed localStorage), Playwright e2e on the local Supabase stack.
**Spec:** `docs/superpowers-optimized/specs/2026-12-22-app-exercise-bank-extra-run-plan-ahead-design.md` §1 "App side".
**Assumptions:**
- Assumes the `exercise_bank` table exists and is filled (Part 1, done 2026-12-22) — will NOT show bank results for a signed-out user (RLS) or before the first online open (then: history + custom only).
- Assumes the coach's `norm_name` rules (Python, `resilio/core/lifting/bank.py`) are the reference; the TS port must give the same keys for the test strings below.
- Assumes e2e runs on the local stack (Docker + `npx supabase start` from `apps/hyrox`); if Docker is not running, the e2e task STOPs and reports, unit tests still gate each task.

**Branch:** `feat/app-exercise-bank` · **Commands** (from `apps/hyrox`): `pnpm vitest run <file>`, `pnpm build`, `pnpm e2e`.

---

## File structure

| File | Responsibility |
|---|---|
| `src/lib/bank.ts` (create) | `BankRow`, `normName`, `nameIndex`, `muscleText`, `pickerOptions`, `exactPick`, `ExercisePick` |
| `src/lib/bank.test.ts` (create) | tests |
| `src/lib/bankdata.ts` (create) | `fetchBank(client)`, `loadBankCache`, `saveBankCache` |
| `src/lib/bankdata.test.ts` (create) | tests (fake client, stubbed localStorage) |
| `src/state/useBank.ts` (create) | hook: cache first, one refresh per app run |
| `src/lib/history.ts` (modify) | `buildLastIndex(logs, excludeId?, byName?)` |
| `src/lib/logs.ts` (modify) | `addExercise` / `replaceExercise` accept `string \| ExercisePick` |
| `src/lib/consistency.ts` (modify) | `setsByMuscle(logs, today, muscleOf)`; no `muscles.json` |
| `src/components/workout/ExercisePicker.tsx` (create) | the picker sheet |
| `src/components/workout/LiftingWorkout.tsx`, `WorkoutScreen.tsx`, `src/screens/LogScreen.tsx`, `src/screens/Progress.tsx`, `src/App.tsx` (modify) | wiring |
| `src/styles/workout.css` (modify) | picker rows |
| `src/lib/muscles.json`, `scripts/gen-muscles.py` (delete) | retired |
| `e2e/*.spec.ts` (modify) + `e2e/picker.spec.ts` (create) | e2e |

---

### Task 1: `bank.ts` — names, index, picker options

**Files:** Create `src/lib/bank.ts`, `src/lib/bank.test.ts`
**Security flag:** `none`
**Does NOT cover:** typos ("gobblet") — substring match on normalised words only.

- [x] **Step 1: Write failing tests**

```ts
// src/lib/bank.test.ts
import { describe, expect, it } from "vitest";
import { exactPick, muscleText, nameIndex, normName, pickerOptions, type BankRow } from "./bank";
import type { LastIndex } from "./types";

const row = (id: string, name: string, extra: Partial<BankRow> = {}): BankRow => ({
  id, name, aliases: [], primary_muscle: null, other_muscles: [], equipment: [], kind: "strength", ...extra,
});
const BANK: BankRow[] = [
  row("H1", "Goblet Squats", { aliases: ["Goblet Squat"], primary_muscle: "quadriceps", other_muscles: ["glutes"], equipment: ["Dumbbells"] }),
  row("H2", "Squat (Barbell)", { primary_muscle: "quadriceps" }),
  row("b_devil-press", "Devil Press", { primary_muscle: "shoulders", other_muscles: ["chest", "triceps"], equipment: ["Dumbbells"] }),
  row("H4", "Run", { aliases: ["Running", "Easy Run"], kind: "cardio" }),
  row("b_forward-bend", "Forward Bend", { kind: "mobility" }),
];
const LAST: LastIndex = {
  H1: { date: "2026-12-10", title: "Goblet Squat", sets: [{ type: "normal", weight_kg: 20, reps: 10, duration_seconds: null, distance_meters: null, done: true }] },
  X9: { date: "2026-12-12", title: "Sled drag (my own)", sets: [{ type: "normal", weight_kg: null, reps: 10, duration_seconds: null, distance_meters: null, done: true }] },
};

describe("normName (same keys as the coach's norm_name)", () => {
  it("ignores case, plurals, hyphens, deadlift spelling", () => {
    expect(normName("Goblet Squats")).toBe(normName("goblet squat"));
    expect(normName("Romanian Dead Lifts")).toBe(normName("Romanian Deadlift"));
    expect(normName("Push-Ups")).toBe(normName("Push Up"));
    expect(normName("Farmer’s Carry")).toBe(normName("Farmer's Carry"));
    expect(normName("Cross Press")).toBe("cross press");
    expect(normName("Overhead Press (Dumbbell)")).toBe("overhead press dumbbell");
  });
});

describe("nameIndex", () => {
  it("maps names and aliases to the id", () => {
    const idx = nameIndex(BANK);
    expect(idx[normName("easy runs")]).toBe("H4");
    expect(idx[normName("Goblet Squat")]).toBe("H1");
  });
});

describe("muscleText", () => {
  it("strength shows main + others, others show the kind", () => {
    expect(muscleText(BANK[2])).toBe("Shoulders · chest, triceps");
    expect(muscleText(BANK[3])).toBe("Cardio");
    expect(muscleText(BANK[4])).toBe("Mobility");
  });
});

describe("pickerOptions", () => {
  it("empty query: done before only, newest first, bank names win", () => {
    const o = pickerOptions("", BANK, LAST);
    expect(o.doneBefore.map((d) => d.title)).toEqual(["Sled drag (my own)", "Goblet Squats"]);
    expect(o.bank).toEqual([]);
    expect(o.custom).toBeNull();
  });

  it("query: done before first, then bank (prefix before contains), no duplicates, custom when no exact match", () => {
    const o = pickerOptions("squat", BANK, LAST);
    expect(o.doneBefore.map((d) => d.template_id)).toEqual(["H1"]);
    expect(o.bank.map((b) => b.id)).toEqual(["H2"]);
    expect(o.custom).toBe("squat");
  });

  it("finds by alias and hides custom on an exact name", () => {
    const o = pickerOptions("running", BANK, LAST);
    expect(o.bank.map((b) => b.id)).toEqual(["H4"]);
    expect(o.custom).toBeNull();
  });
});

describe("exactPick", () => {
  it("bank name or alias -> bank id and name; history title -> its id; else custom", () => {
    expect(exactPick("goblet squat", BANK, LAST)).toEqual({ title: "Goblet Squats", template_id: "H1" });
    expect(exactPick("Sled drag (my own)", BANK, LAST)).toEqual({ title: "Sled drag (my own)", template_id: "X9" });
    expect(exactPick("  Couch stretch ", BANK, LAST)).toEqual({ title: "Couch stretch", template_id: null });
  });
});
```

- [x] **Step 2: Run to verify they fail**

Run: `pnpm vitest run src/lib/bank.test.ts`
Expected: FAIL — `Failed to resolve import "./bank"`

- [x] **Step 3: Implement**

```ts
// src/lib/bank.ts
// Exercise bank (Supabase `exercise_bank`, filled by the coach): names, search and picks for the exercise picker.
// normName must give the same keys as the coach's norm_name (resilio/core/lifting/bank.py).
import type { LastIndex } from "./types";

export type BankKind = "strength" | "cardio" | "warmup" | "mobility";

export interface BankRow {
  id: string;
  name: string;
  aliases: string[];
  primary_muscle: string | null;
  other_muscles: string[];
  equipment: string[];
  kind: BankKind;
}

/** What the picker hands back: a bank / history exercise (id) or a custom name (null id). */
export interface ExercisePick { title: string; template_id: string | null }

export function normName(s: string): string {
  let t = s.toLowerCase().replace(/&/g, " and ").replace(/[‘’]/g, "'");
  t = t.replace(/dead\s*lifts?/g, "deadlift");
  t = t.replace(/\b(push|pull|sit|step|chin)[\s-]*ups?\b/g, "$1 up");
  t = t.replace(/[^a-z0-9]+/g, " ");
  return t.split(" ").filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)).join(" ");
}

/** normalised name or alias -> bank id (first wins, like the coach). */
export function nameIndex(bank: BankRow[]): Record<string, string> {
  const idx: Record<string, string> = {};
  for (const r of bank) for (const n of [r.name, ...r.aliases]) idx[normName(n)] ??= r.id;
  return idx;
}

const MUSCLE: Record<string, string> = {
  quadriceps: "quads", upper_back: "upper back", lower_back: "lower back", full_body: "full body",
};
const human = (m: string) => MUSCLE[m] ?? m.replace(/_/g, " ");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function muscleText(r: BankRow): string {
  if (r.kind !== "strength") return r.kind === "warmup" ? "Warm-up" : cap(r.kind);
  if (!r.primary_muscle) return "";
  const others = r.other_muscles.map(human).join(", ");
  return cap(human(r.primary_muscle)) + (others ? ` · ${others}` : "");
}

export interface DoneOption { template_id: string; title: string; date: string; row: BankRow | null }
export interface PickerOptions { doneBefore: DoneOption[]; bank: BankRow[]; custom: string | null }

const BANK_LIMIT = 40;

/** Done before (history, newest first; bank name when known), then bank matches, then the custom name. */
export function pickerOptions(query: string, bank: BankRow[], last: LastIndex): PickerOptions {
  const q = normName(query);
  const byId = new Map(bank.map((r) => [r.id, r]));
  const names = (r: BankRow | null, title: string) => (r ? [r.name, ...r.aliases] : [title]).map(normName);
  const hit = (keys: string[]) => !q || keys.some((k) => k.includes(q));
  const doneBefore = Object.entries(last)
    .map(([id, e]) => ({ template_id: id, title: byId.get(id)?.name ?? e.title, date: e.date, row: byId.get(id) ?? null }))
    .filter((d) => hit(names(d.row, d.title)))
    .sort((a, b) => b.date.localeCompare(a.date));
  if (!q) return { doneBefore, bank: [], custom: null };
  const seen = new Set(doneBefore.map((d) => d.template_id));
  const rank = (r: BankRow) => {
    const keys = names(r, r.name);
    if (keys.some((k) => k.startsWith(q))) return 0;
    if (keys.some((k) => k.split(" ").some((w) => w.startsWith(q)))) return 1;
    return 2;
  };
  const found = bank.filter((r) => !seen.has(r.id) && hit(names(r, r.name)))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)).slice(0, BANK_LIMIT);
  const exact = [...doneBefore.flatMap((d) => names(d.row, d.title)), ...found.flatMap((r) => names(r, r.name))].includes(q);
  return { doneBefore, bank: found, custom: exact ? null : query.trim() };
}

/** ADD / Enter with typed text: exact bank name or alias, else an exact history title, else a custom name. */
export function exactPick(query: string, bank: BankRow[], last: LastIndex): ExercisePick {
  const t = query.trim();
  const q = normName(t);
  const id = nameIndex(bank)[q];
  if (id) return { title: bank.find((r) => r.id === id)!.name, template_id: id };
  const h = Object.entries(last).find(([, e]) => normName(e.title) === q);
  if (h) return { title: h[1].title, template_id: h[0] };
  return { title: t, template_id: null };
}
```

- [x] **Step 4: Run to verify**

Run: `pnpm vitest run src/lib/bank.test.ts`
Expected: PASS (8 tests)

- [x] **Step 5: Cross-check with the coach** (same keys)

Run (repo root): `poetry run python -c "from resilio.core.lifting.bank import norm_name as n; print([n(s) for s in ['Goblet Squats','Romanian Dead Lifts','Push-Ups','Farmer’s Carry','Cross Press','Overhead Press (Dumbbell)']])"`
Expected: `['goblet squat', 'romanian deadlift', 'push up', 'farmer s carry', 'cross press', 'overhead press dumbbell']` — the TS `normName` gives the same strings for these inputs (add an `it` asserting exactly these six values in `bank.test.ts` if any differ, then fix the TS).

- [x] **Step 6: Commit**

```bash
git add apps/hyrox/src/lib/bank.ts apps/hyrox/src/lib/bank.test.ts
git commit -m "feat(app): exercise bank names, search and picks"
```

---

### Task 2: Bank data — fetch, cache, hook

**Files:** Create `src/lib/bankdata.ts`, `src/lib/bankdata.test.ts`, `src/state/useBank.ts`
**Security flag:** `none` (read-only table, RLS = signed-in users)
**Does NOT cover:** refreshing more than once per app run (the bank changes only when the coach rebuilds it).

- [x] **Step 1: Write failing tests**

```ts
// src/lib/bankdata.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BANK_CACHE_KEY, fetchBank, loadBankCache, saveBankCache } from "./bankdata";
import type { BankRow } from "./bank";

const mem = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear(),
});

const row = (i: number): BankRow => ({ id: `b_${i}`, name: `Ex ${i}`, aliases: [], primary_muscle: null, other_muscles: [], equipment: [], kind: "strength" });

function fakeClient(total: number, error: string | null = null) {
  const calls: [number, number][] = [];
  return {
    calls,
    from: (t: string) => ({
      select: () => ({
        order: () => ({
          range: async (a: number, b: number) => {
            expect(t).toBe("exercise_bank");
            calls.push([a, b]);
            if (error) return { data: null, error: { message: error } };
            return { data: Array.from({ length: Math.max(0, Math.min(b, total - 1) - a + 1) }, (_, i) => row(a + i)), error: null };
          },
        }),
      }),
    }),
  };
}

describe("fetchBank", () => {
  it("pages until a short page", async () => {
    const c = fakeClient(1500);
    const rows = await fetchBank(c as never);
    expect(rows).toHaveLength(1500);
    expect(c.calls).toEqual([[0, 999], [1000, 1999]]);
  });
  it("throws on an error", async () => {
    await expect(fetchBank(fakeClient(0, "boom") as never)).rejects.toThrow("boom");
  });
});

describe("bank cache", () => {
  beforeEach(() => localStorage.clear());
  it("round-trips and ignores a broken cache", () => {
    expect(loadBankCache()).toBeNull();
    saveBankCache([row(1)]);
    expect(loadBankCache()?.map((r) => r.id)).toEqual(["b_1"]);
    localStorage.setItem(BANK_CACHE_KEY, "{");
    expect(loadBankCache()).toBeNull();
  });
});
```

- [x] **Step 2: Run to verify they fail**

Run: `pnpm vitest run src/lib/bankdata.test.ts`
Expected: FAIL — `Failed to resolve import "./bankdata"`

- [x] **Step 3: Implement**

```ts
// src/lib/bankdata.ts
// The exercise bank from Supabase (read-only) and its offline copy in localStorage.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BankRow } from "./bank";

export const BANK_CACHE_KEY = "hyrox-bank";
const PAGE = 1000;
const COLS = "id,name,aliases,primary_muscle,other_muscles,equipment,kind";

export async function fetchBank(client: SupabaseClient): Promise<BankRow[]> {
  const out: BankRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client.from("exercise_bank").select(COLS).order("name").range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as BankRow[];
    out.push(...page);
    if (page.length < PAGE) return out;
  }
}

export function loadBankCache(): BankRow[] | null {
  try {
    const v = localStorage.getItem(BANK_CACHE_KEY);
    const rows = v ? (JSON.parse(v) as { rows?: BankRow[] }).rows : null;
    return Array.isArray(rows) ? rows : null;
  } catch { return null; }
}

export function saveBankCache(rows: BankRow[]): void {
  try { localStorage.setItem(BANK_CACHE_KEY, JSON.stringify({ rows, at: new Date().toISOString() })); } catch { /* quota / private mode */ }
}
```

```ts
// src/state/useBank.ts
// Exercise bank for the picker and Progress: the cached copy at once, refreshed once per app run.
import { useEffect, useState } from "react";
import type { BankRow } from "../lib/bank";
import { fetchBank, loadBankCache, saveBankCache } from "../lib/bankdata";
import { supabase } from "../lib/supabase";

let refreshing: Promise<BankRow[] | null> | null = null;

export function useBank(): BankRow[] {
  const [rows, setRows] = useState<BankRow[]>(() => loadBankCache() ?? []);
  useEffect(() => {
    let live = true;
    refreshing ??= fetchBank(supabase)
      .then((r) => { if (r.length) saveBankCache(r); return r; })
      .catch(() => { refreshing = null; return null; }); // offline: try again on the next mount
    void refreshing.then((r) => { if (live && r?.length) setRows(r); });
    return () => { live = false; };
  }, []);
  return rows;
}
```

- [x] **Step 4: Run to verify**

Run: `pnpm vitest run src/lib/bankdata.test.ts && pnpm tsc --noEmit`
Expected: PASS; no type errors

- [x] **Step 5: Commit**

```bash
git add apps/hyrox/src/lib/bankdata.ts apps/hyrox/src/lib/bankdata.test.ts apps/hyrox/src/state/useBank.ts
git commit -m "feat(app): load and cache the exercise bank"
```

---

### Task 3: History knows past custom names that the bank has

**Files:** Modify `src/lib/history.ts`; Test `src/lib/history.test.ts`
**Security flag:** `none`
**Does NOT cover:** renaming titles inside stored logs (logs keep what was typed; only the index key changes).

- [x] **Step 1: Write failing test** (append to `src/lib/history.test.ts`; reuse that file's log helpers if present, else build a minimal `SessionLog` as below)

```ts
import { buildLastIndex } from "./history";
import { normName } from "./bank";
import type { LogMap, SessionLog } from "./types";

const doneLog = (id: string, date: string, title: string, template_id: string | null): SessionLog => ({
  id, planned_session_id: null, date, kind: "strength", title: "Lift", status: "done", started_at: `${date}T10:00:00Z`,
  ended_at: null, rpe: null, notes: "", flag_for_coach: false, source: "app", deleted: false, updated_at: `${date}T11:00:00Z`,
  payload: { exercises: [{ template_id, title, sets: [{ type: "normal", weight_kg: 16, reps: 10, duration_seconds: null, distance_meters: null, done: true }] }] },
});

describe("buildLastIndex with the bank's names", () => {
  it("a past custom name the bank knows is indexed under the bank id", () => {
    const logs: LogMap = { a: doneLog("a", "2026-12-01", "devil press", null), b: doneLog("b", "2026-12-02", "Couch stretch", null) };
    const idx = buildLastIndex(logs, undefined, { [normName("Devil Press")]: "b_devil-press" });
    expect(Object.keys(idx)).toEqual(["b_devil-press"]);
    expect(idx["b_devil-press"].title).toBe("devil press");
  });
  it("without the index nothing changes", () => {
    expect(buildLastIndex({ a: doneLog("a", "2026-12-01", "devil press", null) })).toEqual({});
  });
});
```

- [x] **Step 2: Run to verify it fails**

Run: `pnpm vitest run src/lib/history.test.ts`
Expected: FAIL — first test gets `[]` keys

- [x] **Step 3: Implement** — in `src/lib/history.ts`:

```ts
import { normName } from "./bank";
```

and replace `buildLastIndex` with:

```ts
/** Newest done working sets per exercise template. `excludeId` = the log being edited. `byName` (bank name
 *  index) gives past exercises logged without an id the bank's id when the bank knows the name. */
export function buildLastIndex(logs: LogMap, excludeId?: string, byName?: Record<string, string>): LastIndex {
  const idx: LastIndex = {};
  const done = Object.values(logs)
    .filter((l) => !l.deleted && l.status === "done" && l.kind === "strength" && l.id !== excludeId && l.payload.exercises)
    .sort(newestFirst);
  for (const l of done)
    for (const e of l.payload.exercises!) {
      const id = e.template_id ?? (byName ? byName[normName(e.title)] : undefined);
      if (!id || idx[id]) continue;
      const w = working(e.sets);
      if (w.length) idx[id] = { date: l.date, title: e.title, sets: w };
    }
  return idx;
}
```

- [x] **Step 4: Run to verify**

Run: `pnpm vitest run src/lib/history.test.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add apps/hyrox/src/lib/history.ts apps/hyrox/src/lib/history.test.ts
git commit -m "feat(app): history matches past custom names to the bank"
```

---

### Task 4: Add / replace with a picked exercise

**Files:** Modify `src/lib/logs.ts`; Test `src/lib/logs.test.ts`
**Security flag:** `none`
**Does NOT cover:** changing an exercise already in the log to another id without ⇄ (unchanged behaviour).

- [x] **Step 1: Write failing tests** (append to `src/lib/logs.test.ts`; `newPlannedLog`, `strengthRef`, `LAST`, `T0`, `T1` are that file's helpers)

```ts
describe("add / replace with a picked exercise", () => {
  it("addExercise takes the picked id and name; kg from that id's history", () => {
    const last = { ...LAST, "b_devil-press": { date: "2026-12-01", title: "devil press", sets: [{ type: "normal", weight_kg: 17.5, reps: 8, duration_seconds: null, distance_meters: null, done: true }] } };
    const l = addExercise(newPlannedLog(strengthRef(), LAST, T0), { title: "Devil Press", template_id: "b_devil-press" }, last, T1);
    const e = l.payload.exercises!.at(-1)!;
    expect([e.template_id, e.title, e.sets[0].ph?.weight_kg, e.sets[0].ph?.reps]).toEqual(["b_devil-press", "Devil Press", 17.5, 8]);
  });

  it("a custom pick keeps a null id", () => {
    const l = addExercise(newPlannedLog(strengthRef(), LAST, T0), { title: "Couch stretch", template_id: null }, LAST, T1, "cooldown");
    expect(l.payload.exercises!.at(-1)!.template_id).toBeNull();
  });

  it("replaceExercise takes the picked id and name", () => {
    const base = newPlannedLog(strengthRef(), LAST, T0);
    const l = replaceExercise(base, 0, { title: "Goblet Squats", template_id: "H1" }, LAST, T1);
    const nu = l.payload.exercises![0];
    expect([nu.template_id, nu.title]).toEqual(["H1", "Goblet Squats"]);
  });
});
```

- [x] **Step 2: Run to verify they fail**

Run: `pnpm vitest run src/lib/logs.test.ts`
Expected: FAIL — TypeScript/argument error or wrong `template_id` (`null`) in the first test

- [x] **Step 3: Implement** — in `src/lib/logs.ts`:

```ts
import type { ExercisePick } from "./bank";

/** A picked exercise (picker) or a typed name (history match by title, as before). */
function resolvePick(pick: string | ExercisePick, last: LastIndex): { id: string | null; title: string; hist: LastEntry | undefined } {
  if (typeof pick !== "string") return { id: pick.template_id, title: pick.title.trim(), hist: pick.template_id ? last[pick.template_id] : undefined };
  const t = pick.trim();
  const hit = findLast(last, t);
  return { id: hit?.[0] ?? null, title: hit?.[1].title ?? t, hist: hit?.[1] };
}
```

(import `LastEntry` from `./types` if not imported.) Then in `addExercise` change the signature to `pick: string | ExercisePick` and its body to:

```ts
  const { id, title, hist } = resolvePick(pick, last);
  if (!title) return log;
  const lw = hist?.sets[0];
  const ph: Ph = { weight_kg: roundKg(lw?.weight_kg), reps: lw?.reps ?? null, duration_seconds: null };
  return edit(log, now, (l) => {
    exOf(l).push({
      template_id: id, title, section, added: true, target: null,
      sets: [emptySet("normal", { ...ph }), emptySet("normal", { ...ph })],
    });
  });
```

and in `replaceExercise` (signature `pick: string | ExercisePick`) replace the lines that compute `t`, `hit` and `kg` and the uses of `hit?.[0] ?? null` / `hit?.[1].title ?? t` with:

```ts
  const { id, title: t, hist } = resolvePick(pick, last);
  const old = log.payload.exercises?.[ei];
  const left = old?.sets.filter((s) => !s.done) ?? [];
  if (!old || !t || !left.length) return log;
  const kg = roundKg(hist?.sets[0]?.weight_kg);
```

using `id` for `template_id` / `exercise_template_id` and `t` for `title` in the new exercise and its `target`. Keep every other line of the function unchanged.

- [x] **Step 4: Run to verify**

Run: `pnpm vitest run src/lib/logs.test.ts src/lib/workout.test.ts && pnpm tsc --noEmit`
Expected: PASS (old string-based tests unchanged)

- [x] **Step 5: Commit**

```bash
git add apps/hyrox/src/lib/logs.ts apps/hyrox/src/lib/logs.test.ts
git commit -m "feat(app): add and replace exercises from a pick (bank id or custom)"
```

---

### Task 5: Muscle sets from the bank; retire `muscles.json`

**Files:** Modify `src/lib/consistency.ts`, `src/screens/Progress.tsx`; Test the consistency tests file (find it: `grep -rl setsByMuscle src/lib/*.test.ts`); Delete `src/lib/muscles.json`, `scripts/gen-muscles.py`
**Security flag:** `none`
**Does NOT cover:** secondary muscles (Progress counts the primary muscle per set, as before).

- [x] **Step 1: Write failing test** (append to that test file)

```ts
import { muscleOf } from "./consistency";
import type { BankRow } from "./bank";

it("muscleOf: strength rows give their primary muscle; cardio / warm-up / mobility / full body give none", () => {
  const r = (id: string, kind: BankRow["kind"], m: string | null): BankRow =>
    ({ id, name: id, aliases: [], primary_muscle: m, other_muscles: [], equipment: [], kind });
  const of = muscleOf([r("a", "strength", "chest"), r("b", "cardio", "quadriceps"), r("c", "strength", "full_body"), r("d", "mobility", "hamstrings")]);
  expect([of("a"), of("b"), of("c"), of("d"), of("zz")]).toEqual(["chest", undefined, undefined, undefined, undefined]);
});
```

and change the existing `setsByMuscle(logs, today)` calls in that file to `setsByMuscle(logs, today, of)` where `of` is built with `muscleOf([...])` from rows giving the ids those tests use the same muscles they expect (read the test's expectations; give each template id used there a strength row with that muscle).

- [x] **Step 2: Run to verify it fails**

Run: `pnpm vitest run src/lib/consistency.test.ts` (or the file found above)
Expected: FAIL — `muscleOf` is not exported

- [x] **Step 3: Implement** — in `src/lib/consistency.ts` remove `import muscles from "./muscles.json";` and `const MUSCLES = …`, add:

```ts
import type { BankRow } from "./bank";

const NOT_A_GROUP = new Set(["other", "cardio", "full_body"]);

/** template id -> primary muscle group, from the bank (strength rows only). */
export function muscleOf(bank: BankRow[]): (id: string) => string | undefined {
  const m = new Map(bank.filter((r) => r.kind === "strength" && r.primary_muscle && !NOT_A_GROUP.has(r.primary_muscle))
    .map((r) => [r.id, r.primary_muscle as string]));
  return (id) => m.get(id);
}
```

change the signature to `setsByMuscle(logs: LogMap, today: string, muscle: (id: string) => string | undefined)` and the lookup to `const g = e.template_id ? muscle(e.template_id) : undefined;`.

In `src/screens/Progress.tsx`: `import { useBank } from "../state/useBank";`, `import { muscleOf } from "../lib/consistency";` (merge with the existing import), and

```tsx
  const bank = useBank();
  const muscle = useMemo(() => muscleOf(bank), [bank]);
  const muscles = setsByMuscle(logs, today, muscle);
```

(add `useMemo` to the React import if missing). Delete `src/lib/muscles.json` and `scripts/gen-muscles.py`; `grep -rn "muscles.json\|gen-muscles" apps/hyrox` must return nothing.

- [x] **Step 4: Run to verify**

Run: `pnpm vitest run && pnpm tsc --noEmit`
Expected: all unit tests PASS; no type errors

- [x] **Step 5: Commit**

```bash
git add -A apps/hyrox/src/lib/consistency.ts apps/hyrox/src/lib/*.test.ts apps/hyrox/src/screens/Progress.tsx apps/hyrox/src/lib/muscles.json apps/hyrox/scripts/gen-muscles.py
git commit -m "feat(app): Progress muscle sets from the exercise bank; retire muscles.json"
```

---

### Task 6: The picker sheet, wired into the workout

**Files:** Create `src/components/workout/ExercisePicker.tsx`; Modify `src/components/workout/LiftingWorkout.tsx`, `src/components/workout/WorkoutScreen.tsx`, `src/screens/LogScreen.tsx`, `src/App.tsx`, `src/styles/workout.css`
**Security flag:** `none`
**Does NOT cover:** HYROX station items (they are not bank exercises); filtering by muscle or equipment (search only).

- [x] **Step 1: Create the component**

```tsx
// src/components/workout/ExercisePicker.tsx
// "+ Add exercise" / "⇄ Replace": search box; Done before (history, last top set), Exercises (bank: muscles ·
// equipment), and "Add “…” as custom". ADD / Enter takes the exact name (bank, alias or history) else a custom one.
import { useEffect, useMemo, useState } from "react";
import { exactPick, muscleText, pickerOptions, type BankRow, type ExercisePick } from "../../lib/bank";
import { lastText } from "../../lib/history";
import type { LastIndex } from "../../lib/types";
import { Sheet2 } from "./parts";

export default function ExercisePicker({ open, title, sub, inputLabel, action, bank, last, onClose, onPick }: {
  open: boolean; title: string; sub?: string; inputLabel: string; action: string;
  bank: BankRow[]; last: LastIndex; onClose: () => void; onPick: (p: ExercisePick) => void;
}) {
  const [q, setQ] = useState("");
  useEffect(() => { if (open) setQ(""); }, [open]);
  const o = useMemo(() => pickerOptions(q, bank, last), [q, bank, last]);
  const pick = (p: ExercisePick) => { onPick(p); setQ(""); };
  return (
    <Sheet2 open={open} onClose={onClose} label={title}>
      <div className="sh-head">
        <h2 className="sh-title">{title}</h2>
        {sub && <span className="sh-sub">{sub}</span>}
      </div>
      <form className="pk-search" onSubmit={(ev) => { ev.preventDefault(); if (q.trim()) pick(exactPick(q, bank, last)); }}>
        <input className="sh-input" aria-label={inputLabel} autoFocus value={q} placeholder="Search or type a name"
          autoComplete="off" onChange={(ev) => setQ(ev.target.value)} />
        <button type="submit" className="btn-1" disabled={!q.trim()}>{action}</button>
      </form>
      <div className="pk-list" role="list">
        {o.doneBefore.length > 0 && <div className="pk-h">DONE BEFORE</div>}
        {o.doneBefore.slice(0, 30).map((d) => (
          <button key={d.template_id} role="listitem" className="pk-row" onClick={() => pick({ title: d.title, template_id: d.template_id })}>
            <b>{d.title}</b><span>{lastText(last[d.template_id])}</span>
          </button>
        ))}
        {o.bank.length > 0 && <div className="pk-h">EXERCISES</div>}
        {o.bank.map((r) => (
          <button key={r.id} role="listitem" className="pk-row" onClick={() => pick({ title: r.name, template_id: r.id })}>
            <b>{r.name}</b><span>{[muscleText(r), r.equipment.join(", ")].filter(Boolean).join(" · ")}</span>
          </button>
        ))}
        {o.custom && (
          <button role="listitem" className="pk-row pk-custom" onClick={() => pick({ title: o.custom!, template_id: null })}>
            <b>Add “{o.custom}” as custom</b><span>Not in the bank: saved with this name</span>
          </button>
        )}
        {!q && bank.length > 0 && <p className="mute pk-hint">Type to search {bank.length} exercises.</p>}
        {!q && bank.length === 0 && <p className="mute pk-hint">Exercise bank not loaded yet: type a name.</p>}
      </div>
    </Sheet2>
  );
}
```

- [x] **Step 2: Wire it into `LiftingWorkout.tsx`**
  - Props: add `bank: BankRow[]` to `LiftingWorkout` (`{ log, last, bank, commit }`).
  - Remove the `<datalist id="exlist">…</datalist>` line, the `exerciseTitles` import, and the whole `ReplaceSheet` function.
  - State: `const [adding, setAdding] = useState<Section | null>(null);`
  - Replace each section's `<AddForm text="+ Add exercise" … />` with
    `<button className="dashed lg" onClick={() => setAdding(b.section)}>+ Add exercise</button>` (same class and text as AddForm's closed state, so the drop target and e2e locators stay).
  - After the sections, render:

```tsx
      <ExercisePicker open={adding != null} title="Add exercise" inputLabel={`Exercise name (${adding ?? "main"})`} action="ADD"
        bank={bank} last={last} onClose={() => setAdding(null)}
        onPick={(p) => { if (adding) commit(addExercise(log, p, last, nowIso(), adding)); setAdding(null); }} />
      <ExercisePicker open={replace != null} title="Replace exercise" inputLabel="New exercise" action="REPLACE"
        sub={replace != null ? replaceSub(log.payload.exercises?.[replace]) : undefined}
        bank={bank} last={last} onClose={() => setReplace(null)}
        onPick={(p) => { if (replace != null) commit(replaceExercise(log, replace, p, last, nowIso())); setReplace(null); }} />
```

  with, at module level (the old ReplaceSheet's wording):

```ts
const replaceSub = (e: LogExercise | undefined) =>
  e ? `${e.title}: ${e.sets.some((x) => x.done) ? "your done sets stay with it, the new exercise takes the rest." : "the new exercise takes its place."} Only this workout changes, not the plan.` : undefined;
```

  - Imports: `import ExercisePicker from "./ExercisePicker";`, `import type { BankRow } from "../../lib/bank";`; drop `AddForm` from the `./parts` import if nothing else uses it in this file (keep the export in `parts.tsx`: HYROX may use it — `grep -rn AddForm src`).
- [x] **Step 3: Pass the bank and the name index**
  - `WorkoutScreen.tsx` and `src/screens/LogScreen.tsx`: `const bank = useBank();`, `const byName = useMemo(() => nameIndex(bank), [bank]);`, `buildLastIndex(logs, log.id, byName)` (add `byName` to the memo deps), and pass `bank={bank}` wherever `<LiftingWorkout … />` is rendered.
  - `src/App.tsx` line ~126 (`newPlannedLog(s, buildLastIndex(logs, s.logId), …)`): `App` gets `const bank = useBank(); const byName = useMemo(() => nameIndex(bank), [bank]);` and uses `buildLastIndex(logs, s.logId, byName)`.
- [x] **Step 4: Styles** — append to `src/styles/workout.css` inside the same layer/block as `.sh-input` (match the file's nesting):

```css
  .pk-search { display: flex; gap: 8px; align-items: stretch; }
  .pk-search .sh-input { flex: 1; min-width: 0; }
  .pk-search .btn-1 { flex: 0 0 auto; padding: 0 16px; }
  .pk-list { display: flex; flex-direction: column; gap: 6px; max-height: 55vh; overflow-y: auto; -webkit-overflow-scrolling: touch; }
  .pk-h { font-size: 11px; letter-spacing: 0.08em; color: var(--text-3); margin: 8px 2px 0; }
  .pk-row { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; text-align: left; padding: 10px 12px;
    border-radius: 10px; background: var(--surface-2, rgba(255,255,255,0.06)); color: var(--text-1); border: 0; }
  .pk-row span { font-size: 13px; color: var(--text-3); }
  .pk-custom { border: 1px dashed var(--text-3); background: transparent; }
  .pk-hint { margin: 8px 2px; }
```

  (use the colour variables that exist in `src/styles/*.css`; check `--surface-2` / `--text-1` exist and swap for the existing names if not.)
- [x] **Step 5: Verify**

Run: `pnpm vitest run && pnpm build`
Expected: unit tests PASS; build succeeds (tsc + vite)

- [x] **Step 6: Commit**

```bash
git add apps/hyrox/src
git commit -m "feat(app): exercise picker for add and replace (done before, bank, custom)"
```

---

### Task 7: e2e — update the add / replace flows, add a picker test

**Files:** Modify `e2e/workout.spec.ts`, `e2e/workout-edit.spec.ts`, `e2e/offline-sync.spec.ts`; Create `e2e/picker.spec.ts`
**Security flag:** `none`
**Does NOT cover:** production data (local stack only).

- [x] **Step 1: Local stack up** — from `apps/hyrox`: check Docker (`docker info`), then `npx supabase start` (local; applies all migrations incl. `exercise_bank`). If Docker is not running: STOP this task, report, continue with Task 8 (unit tests + build still gate).
- [x] **Step 2: Adapt existing specs** — every `fill(name)` on `Exercise name (…)` / `New exercise` is followed by a click on the sheet's `ADD` / `REPLACE` button (or `press("Enter")`), because the picker replaces the inline form: e.g. in `workout.spec.ts` ~220 and ~233, `offline-sync.spec.ts` ~73, `workout-edit.spec.ts` ~87-108 (`sheet` = `page.getByRole("dialog", { name: "Replace exercise" })`). Keep the assertions (titles typed by hand are custom or history matches, as before).
- [x] **Step 3: New spec**

```ts
// e2e/picker.spec.ts — the exercise picker finds a bank exercise and saves its id.
import { expect, test } from "@playwright/test";
import { rest, signIn } from "./stack";

test.beforeEach(async () => {
  await rest("session_logs?source=eq.app", { method: "DELETE" });
  await rest("exercise_bank?id=neq.__none__", { method: "DELETE" });
  await rest("exercise_bank", { method: "POST", body: JSON.stringify([
    { id: "b_devil-press", name: "Devil Press", aliases: ["DB Devil Press"], primary_muscle: "shoulders", other_muscles: ["chest"],
      equipment: ["Dumbbells"], kind: "strength" },
  ]), headers: { Prefer: "return=minimal" } });
});

test("search the bank, pick, the log keeps the bank id", async ({ page }) => {
  await page.clock.setSystemTime(new Date("2026-11-30T17:00:00")); // the seeded "Legs + abs" day (as workout.spec.ts)
  await signIn(page);
  await page.getByRole("button", { name: "START SESSION" }).click();
  const main = page.getByRole("region", { name: "Main" });
  await main.getByRole("button", { name: "+ Add exercise" }).click();
  const sheet = page.getByRole("dialog", { name: "Add exercise" });
  await sheet.getByLabel("Exercise name (main)").fill("devil");
  await sheet.getByRole("listitem").filter({ hasText: "Devil Press" }).click();
  await expect(page.getByText("Devil Press")).toBeVisible();
  for (let i = 0; i < 40; i++) {
    const rows = await (await rest("session_logs?source=eq.app&kind=eq.strength&select=payload")).json() as
      { payload: { exercises: { template_id: string | null; title: string }[] } }[];
    if (rows[0]?.payload.exercises.some((e) => e.template_id === "b_devil-press" && e.title === "Devil Press")) return;
    await page.waitForTimeout(250);
  }
  throw new Error("the picked bank exercise was not saved with its id");
});
```

(`rest()` in `e2e/stack.ts` already merges `init.headers` and sends JSON with the local service key. If the main
section's region is not named "Main", use the name the other specs use for it — `grep -n 'getByRole("region"' e2e/*.ts`.)
- [x] **Step 4: Run**

Run: `pnpm e2e`
Expected: the 4 touched/new specs pass. The 5 specs known to fail on `main` (history, offline-sync, workout — memory 2026-12-14, fixtures older than the logs) may still fail for that old reason: compare with `git stash; pnpm e2e <spec>; git stash pop` and report.
- [x] **Step 5: Stop the stack** (`npx supabase stop`) and commit

```bash
git add apps/hyrox/e2e
git commit -m "test(app): e2e for the exercise picker; add / replace flows use it"
```

---

**Task 7 result (2026-12-22):** picker spec + add/replace flows pass. 5 failures (history:10, history:63, offline-sync:35, workout:31, workout:227) fail identically on 1f853f0 (pre-branch), same assertions: old fixture/date issues, not this branch.

### Task 8: Preview on the iPhone (STOP for the athlete)

**Files:** none
**Security flag:** `none`

- [x] **Step 1:** `pnpm vitest run && pnpm build` from `apps/hyrox` — PASS.
- [x] **Step 2:** Push the branch (`git push -u origin feat/app-exercise-bank`) and get the Vercel preview URL for it. The preview needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` scoped to this branch (memory: preview env is per branch) — add them for `feat/app-exercise-bank` if missing, then redeploy.
- [x] **Step 3: STOP** — athlete opens the preview on the iPhone: + Add exercise (search "goblet", "devil", a custom name), ⇄ Replace, Progress muscle sets. Fix what they report, then Part 3 (extra run).
