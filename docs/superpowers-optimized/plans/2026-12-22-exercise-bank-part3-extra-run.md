# Part 3: log an extra run — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-optimized:subagent-driven-development (recommended) or superpowers-optimized:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "+ Log an extra session" offers RUN next to LIFTING / HYROX: attach a recent Strava run (Forerunner 55 → Garmin → Strava) or type km + time.
**Architecture:** App only (`apps/hyrox`). An extra run is a `SessionRef` with `planned: null`, `kind: "run"`, id `x_<uuid>`. It reuses the existing run LOG flow unchanged: `StravaSheet` (strava Edge Function, attach-once rule) or the manual `LogScreen`/`RunLog` form. The log is created only when a run is attached or the first field is typed, so CANCEL leaves nothing behind. Coach side needs no change: `lift sync` reads strength only, `week_signals` counts adherence only for logs with a `planned_session_id`, training load comes from `resilio sync` (Strava), so nothing is counted twice.
**Tech Stack:** React 19 + TypeScript + Vite, vitest (node env), Playwright e2e on the local Supabase stack.
**Assumptions:**
- Assumes the strava Edge Function needs no change (it takes any `log_id`, 409 when the run is attached to another log) — will NOT cover runs older than the sheet's 3-day window (those go by hand).
- Assumes the existing extra-session rows on Today / Plan (`sessionsOn` lists `source = "app"` logs without `planned_session_id`) — an extra run attached from Strava has `source = "strava"` and would NOT show; Task 1 widens that filter.
- Assumes the athlete keeps recording runs on the watch: the app log is history only (spec §2).

Spec: `docs/superpowers-optimized/specs/2026-12-22-app-exercise-bank-extra-run-plan-ahead-design.md` §2. Branch: `feat/app-exercise-bank`.

## File map

| File | Change |
|---|---|
| `src/lib/logs.ts` | `ExtraKind`, `extraRef()`; `newExtraLog` takes `"run"` and uses `extraRef` |
| `src/lib/plan.ts` | `sessionsOn` lists unplanned logs of source `app` **or** `strava`; `sessionSubtitle` for an extra run |
| `src/lib/planview.ts` | `sessionMeta` for an extra run |
| `src/components/ExtraSheet.tsx` | third choice RUN; button LOG RUN when RUN is picked; Forerunner note removed |
| `src/styles/history.css` | `.kinds2` three columns |
| `src/App.tsx` | RUN → `StravaSheet` with an extra-run ref |
| `src/components/SessionAction.tsx` | an extra run never gets CANCEL · LOG · MOVE nor "Mark as missed" |
| `src/components/RunLog.tsx` | stale "Strava matching comes in a later version" text |
| `src/lib/logs.test.ts`, `src/lib/plan.test.ts`, `src/lib/planview.test.ts` | unit tests |
| `e2e/extra-run.spec.ts` | new e2e |

---

### Task 1: extra-run ref and list rows (lib)

**Files:** Modify `src/lib/logs.ts`, `src/lib/plan.ts`, `src/lib/planview.ts`. Test: `src/lib/logs.test.ts`, `src/lib/plan.test.ts`, `src/lib/planview.test.ts`.

**Security flag:** `none`

**Does NOT cover:** unplanned logs from `hevy` (old history) and `watch` stay off Today / Plan as today; only `app` and `strava` are listed.

- [x] **Step 1: Write failing tests**

In `src/lib/logs.test.ts` (add `extraRef`, `stravaLog` to the import from `./logs`; `RunDetail` type from `./strava`):

```ts
describe("extra run", () => {
  it("extraRef gives an unplanned run ref whose log id is its id", () => {
    expect(extraRef("2026-12-01", "x_r", "run")).toEqual({
      id: "x_r", date: "2026-12-01", kind: "run", title: "Extra run", time: null, planned: null, logId: "x_r" });
    expect(extraRef("2026-12-01", "x_s", "strength").title).toBe("Extra session");
    expect(extraRef("2026-12-01", "x_h", "hyrox").title).toBe("Extra HYROX session");
  });

  it("newExtraLog('run') is an empty, unplanned run log", () => {
    expect(newExtraLog("2026-12-01", "x_r", T0, "run")).toMatchObject({
      id: "x_r", planned_session_id: null, kind: "run", title: "Extra run", source: "app", status: "in_progress",
      payload: { distance_km: null, duration_seconds: null } });
  });

  it("a Strava run attached to an extra run stays unplanned and takes the run's day", () => {
    const run = { id: "16230001", name: "Morning Run", start: "2026-11-30T12:10:00Z", local: "2026-11-30T07:10:00",
      distance_km: 3.62, moving_s: 1395, elapsed_s: 1420, pace_s_per_km: 385, avg_hr: 139, max_hr: 151,
      attached_log_id: null, laps: [], splits: [] };
    const l = stravaLog(extraRef("2026-12-01", "x_r", "run"), run, null, T1);
    expect(l).toMatchObject({ id: "x_r", planned_session_id: null, kind: "run", date: "2026-11-30", status: "done", source: "strava" });
  });
});
```

(If `RunDetail` has more required fields than above, copy them from `src/lib/strava.ts` / an existing `stravaLog` test in `logs.test.ts`; keep the asserted values.)

In `src/lib/plan.test.ts` (reuse the file's plan/log fixtures; a minimal plan with no session on the date is enough):

```ts
it("lists an unplanned run attached from Strava on its day, but not old Hevy logs", () => {
  const strava = { ...newExtraLog("2026-12-01", "x_r", T0, "run"), source: "strava" as const, status: "done" as const };
  const hevy = { ...newExtraLog("2026-12-01", "h_1", T0, "strength"), source: "hevy" as const, status: "done" as const };
  const refs = sessionsOn(PLAN, { x_r: strava, h_1: hevy }, "2026-12-01").filter((r) => !r.planned);
  expect(refs.map((r) => [r.id, r.kind, r.title])).toEqual([["x_r", "run", "Extra run"]]);
});

it("sessionSubtitle says an extra run is not in the plan", () => {
  expect(sessionSubtitle(extraRef("2026-12-01", "x_r", "run"))).toBe("Not in the plan");
  expect(sessionSubtitle(extraRef("2026-12-01", "x_s", "strength"))).toBe("Extra session");
});
```

(`PLAN` / `T0` = the plan fixture and timestamp the file already uses; if `source` values are typed differently in `types.ts`, match them.)

In `src/lib/planview.test.ts`:

```ts
it("sessionMeta: an extra run reads 'Not in the plan'", () => {
  expect(sessionMeta(extraRef("2026-12-01", "x_r", "run"))).toBe("Not in the plan");
  expect(sessionMeta(extraRef("2026-12-01", "x_s", "strength"))).toBe("Extra session");
});
```

- [x] **Step 2: Run, expect FAIL** — `pnpm vitest run src/lib/logs.test.ts src/lib/plan.test.ts src/lib/planview.test.ts` from `apps/hyrox`: `extraRef` is not exported; the Strava extra is not listed; subtitles differ.

- [x] **Step 3: Implement**

`src/lib/logs.ts` (replace `newExtraLog`):

```ts
export type ExtraKind = "strength" | "hyrox" | "run";
const EXTRA_TITLE: Record<ExtraKind, string> = { strength: "Extra session", hyrox: "Extra HYROX session", run: "Extra run" };

/** A session the plan didn't include: its own id is its log id. */
export function extraRef(date: string, id: string, kind: ExtraKind): SessionRef {
  return { id, date, kind, title: EXTRA_TITLE[kind], time: null, planned: null, logId: id };
}

export function newExtraLog(date: string, id: string, now: string, kind: ExtraKind = "strength"): SessionLog {
  return newPlannedLog(extraRef(date, id, kind), {}, now);
}
```

`src/lib/plan.ts`, in `sessionsOn`:

```ts
    if (l.date === date && (l.source === "app" || l.source === "strava") && !l.planned_session_id && !l.deleted)
```

and in `sessionSubtitle`:

```ts
  if (!p) return ref.kind === "strength" ? "Extra session" : ref.kind === "run" ? "Not in the plan" : "";
```

`src/lib/planview.ts`, in `sessionMeta`:

```ts
  if (!p) return [...time, s.kind === "run" ? "Not in the plan" : "Extra session"].join(" · ");
```

- [x] **Step 4: Run, expect PASS** — same command, then `pnpm vitest run` (whole suite) and `pnpm tsc --noEmit`.

- [x] **Step 5: Commit**

```bash
git add apps/hyrox/src/lib/logs.ts apps/hyrox/src/lib/plan.ts apps/hyrox/src/lib/planview.ts apps/hyrox/src/lib/logs.test.ts apps/hyrox/src/lib/plan.test.ts apps/hyrox/src/lib/planview.test.ts
git commit -m "feat(app): extra-run ref; unplanned Strava runs listed on their day"
```

---

### Task 2: RUN in the extra sheet, wired to the Strava / manual flow (UI)

**Files:** Modify `src/components/ExtraSheet.tsx`, `src/styles/history.css`, `src/App.tsx`, `src/components/SessionAction.tsx`, `src/components/RunLog.tsx`.

**Security flag:** `none`

**Does NOT cover:** an extra run's CANCEL / MOVE (it has no plan to miss or move; the athlete discards it from its log page like any log). Strava runs older than 3 days (manual entry).

- [x] **Step 1: ExtraSheet** — `kind` state typed `ExtraKind` (import from `../lib/logs`), `onStart: (k: ExtraKind) => void`. Add a third radio after HYROX:

```tsx
        <button role="radio" aria-checked={kind === "run"} onClick={() => setKind("run")}>
          <Icon name="shoe" size={30} />
          <span className="lab"><b>RUN</b><span>From Strava or by hand</span></span>
        </button>
```

Delete the whole `<div className="run-note">…</div>`. The primary button reads `LOG RUN` (no start icon) when `kind === "run"`, else the icon + `START` as today. Update the header comment ("LIFTING, HYROX or RUN").

- [x] **Step 2: CSS** — in `src/styles/history.css`: `.kinds2 { grid-template-columns: repeat(3, minmax(0, 1fr)); }`, `.kinds2 button { height: 124px; padding: 12px; }`, `.kinds2 .lab b { font-size: 18px; }`. Leave `.run-note` (unused now) only if another file uses it — `grep -rn "run-note" src`; delete the rule if not.

- [x] **Step 3: App.tsx** — import `extraRef`, type `ExtraKind`. Replace `startExtra`:

```tsx
  const startExtra = (kind: ExtraKind) => {
    setExtraOpen(false);
    const id = `x_${crypto.randomUUID()}`;
    // A run is logged, not started: pick it on Strava or type it; nothing is saved until then.
    if (kind === "run") { setLogRef(extraRef(today, id, "run")); return; }
    const l = newExtraLog(today, id, nowIso(), kind);
    save(l);
    setOpen({ id: l.id, draft: null });
    window.scrollTo(0, 0);
  };
```

(`StravaSheet`'s existing `onLogged` → log page and `onManual` → `openRef(s)` already handle the ref; `openRef` makes a draft for a run, saved on the first typed value.)

- [x] **Step 4: SessionAction** — in the `s.kind === "run"` branch, an extra run (`!s.planned`) gets neither the action bar nor "Mark as missed":

```tsx
  if (s.kind === "run")
    return (
      <>
        <div className="watch-line"><Icon name="watch" size={20} color="var(--text-3)" /><span>Record it on your Forerunner.</span></div>
        {planned && s.planned ? <ActionBar s={s} {...planned} />
          : <><button className="btn-start view" onClick={() => onOpen(s)}>LOG RUN</button>{s.planned && missed}</>}
      </>
    );
```

Update the header comment: "Planned runs get CANCEL · LOG · MOVE …; an extra run only LOG RUN until it is done."

- [x] **Step 5: RunLog** — replace the `<p className="mute">` text with: `Record it on your Forerunner as usual. Type the distance and time here only when Strava doesn't have the run.`

- [x] **Step 6: Verify** — `pnpm vitest run && pnpm tsc --noEmit && pnpm build` from `apps/hyrox`: PASS.

- [x] **Step 7: Commit**

```bash
git add apps/hyrox/src/components/ExtraSheet.tsx apps/hyrox/src/styles/history.css apps/hyrox/src/App.tsx apps/hyrox/src/components/SessionAction.tsx apps/hyrox/src/components/RunLog.tsx
git commit -m "feat(app): log an extra run from Strava or by hand"
```

---

### Task 3: e2e for the extra run

**Files:** Create `e2e/extra-run.spec.ts`. Needs Docker + the local stack (`npx supabase start` from `apps/hyrox`, local only; never `--remote`). If Docker is not running: STOP this task and report.

**Security flag:** `none`

- [x] **Step 1: Write the spec** — same setup as `e2e/run-actions.spec.ts` (copy its `mockStrava`, `STRAVA_RUN`, `beforeEach` / `afterAll` cleanup and `page.clock.setSystemTime(new Date("2026-12-01T09:00:00"))`; `rest`, `shot`, `signIn` from `./stack`).

```ts
type Row = { id: string; planned_session_id: string | null; kind: string; status: string; source: string; date: string; payload: Record<string, unknown> };
const extraRun = async (): Promise<Row | undefined> =>
  ((await (await rest("session_logs?kind=eq.run&planned_session_id=is.null&deleted=is.false&select=*")).json()) as Row[])[0];

async function openExtraRun(page: Page) {
  await page.getByRole("button", { name: "+ Log an extra session" }).click();
  const sheet = page.getByRole("dialog", { name: "Log an extra session" });
  await expect(sheet.getByRole("radio")).toHaveText([/LIFTING/, /HYROX/, /RUN/]);
  await expect(sheet.getByText("Extra runs aren't logged here")).toHaveCount(0);
  await sheet.getByRole("radio", { name: /RUN/ }).click();
  await shot(page, "09-extra-run");
  await sheet.getByRole("button", { name: "LOG RUN" }).click();
  return page.getByRole("dialog", { name: "Log from Strava" });
}

test("extra run from Strava: attached, unplanned, shown on its day", async ({ page }) => {
  await mockStrava(page, [STRAVA_RUN]);
  await signIn(page);
  const sheet = await openExtraRun(page);
  await sheet.getByRole("button", { name: /3\.62/ }).click();
  await expect(page.getByText("Not in the plan. It counts as an extra run in this week's total.")).toBeVisible();
  await expect.poll(async () => { const l = await extraRun(); return l && [l.id.startsWith("x_"), l.status, l.source, l.date, l.payload.distance_km]; })
    .toEqual([true, "done", "strava", "2026-12-01", 3.62]);
});

test("extra run by hand: CANCEL leaves nothing; km + time → done; no CANCEL · LOG · MOVE on it", async ({ page }) => {
  await mockStrava(page, []);
  await signIn(page);
  let sheet = await openExtraRun(page);
  await page.locator(".sheet2").click({ position: { x: 5, y: 5 } }); // Sheet2 closes on a backdrop tap
  await expect(sheet).toBeHidden();
  expect(await extraRun()).toBeUndefined();

  sheet = await openExtraRun(page);
  await expect(sheet.getByText("No run found on Strava")).toBeVisible();
  await sheet.getByRole("button", { name: "ENTER MANUALLY" }).click();
  await page.getByLabel("Distance in km").fill("5");
  await page.getByLabel("Distance in km").blur();
  await page.getByLabel("Time").fill("27:30");
  await page.getByRole("button", { name: "Finish session" }).click();
  await expect.poll(async () => { const l = await extraRun(); return l && [l.status, l.source, l.payload.distance_km, l.payload.duration_seconds]; })
    .toEqual(["done", "app", 5, 1650]);
  await expect(page.getByRole("group", { name: "Extra run: actions" })).toHaveCount(0);
});
```

Adjust only selectors that differ in the real DOM (the Strava row's accessible name is `"<when>, <stats>"` from `stravaRow`; the way a `Sheet2` closes — check how `picker.spec.ts` / `run-actions.spec.ts` close one). Keep every assertion's meaning.

- [x] **Step 2: Run** — `pnpm e2e e2e/extra-run.spec.ts e2e/run-actions.spec.ts` from `apps/hyrox`: PASS (run-actions guards the planned-run flow that Task 2 touched).

- [x] **Step 3: Commit**

```bash
git add apps/hyrox/e2e/extra-run.spec.ts
git commit -m "test(app): e2e for the extra run (Strava and by hand)"
```

---

### Task 4: preview and iPhone check

- [x] **Step 1:** `pnpm vitest run && pnpm build` from `apps/hyrox` — PASS.
- [x] **Step 2:** `git push origin feat/app-exercise-bank`; compare `git ls-remote origin feat/app-exercise-bank` with `git rev-parse HEAD` (push output can hide a rejection). The branch already has its preview env vars; get the new preview URL (`vercel ls hyrox` or the Vercel MCP `list_deployments`) and check its bundle still contains `zxhlpqjbxapdnlmogxur.supabase.co`.
- [x] **Step 3: STOP** — athlete on the iPhone: + Log an extra session → RUN → pick today's Forerunner run from Strava; and once by hand; the run shows on Today with its km, and in Log. Fix what they report, then Part 4 (plan a session ahead).
