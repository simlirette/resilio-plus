# Part 4: plan a session ahead (LIFTING + HYROX) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-optimized:subagent-driven-development (recommended) or superpowers-optimized:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The athlete builds a lifting or HYROX session for a chosen day, sees it on Today / Plan as "Planned by you", edits or deletes it, and STARTs it later with the targets as the live workout's placeholders.
**Architecture:** A self-planned session is a `session_logs` row with the new status `planned` (`planned_session_id` null, id `x_<uuid>`, `started_at` null). The workout screen opens in **planning mode** whenever the log's status is `planned`: the same exercise / station lists, but the values typed are targets (no ✓, no timers, no clock, no progress bar). START (`startPlanned`) moves every typed value into the set / item placeholder `ph`, clears the values, sets `in_progress`, `started_at` = now and the date = today. The coach and the automation never count `planned` (only `done`, and `missed` for coach sessions).
**Tech Stack:** React 19 + TS + Vite, vitest, Playwright e2e on the local Supabase stack; Python (pytest) for `week_signals`; Supabase migration.
**Assumptions:**
- Assumes targets are typed into the set / item value fields while planning and moved to `ph` at START — will NOT keep a target and a done value side by side before START (there is nothing done before START).
- Assumes a self-planned HYROX session repeats its round-1 stations for N rounds (`repeatRounds`) — will NOT plan rounds with different stations each.
- Assumes days from today to today + 13 — will NOT plan further ahead or in the past.
- Assumes the production migration runs before the athlete opens the preview — the old check would reject a `planned` row (sync error 500).

Spec: `docs/superpowers-optimized/specs/2026-12-22-app-exercise-bank-extra-run-plan-ahead-design.md` §3. Branch `feat/app-exercise-bank`.

## File map

| File | Change |
|---|---|
| `supabase/migrations/20261223000000_planned_status.sql` | status check adds `planned` |
| `src/lib/types.ts` | `LogStatus` adds `planned`; `SessionRef.byYou?` |
| `src/lib/logs.ts` | `newSelfPlan`, `startPlanned`, `repeatRounds` |
| `src/lib/plan.ts` | `sessionsOn` marks `byYou` |
| `src/lib/planview.ts` | `sessionMeta` / `sessionResult` for `planned`; `selfPreview` |
| `src/lib/logview.ts` | Log tab skips `planned`; `logMeta` "Planned" |
| `src/lib/syncview.ts` | " · planned" |
| `src/components/PlanSheet.tsx` (new) | day · kind · name → PLAN IT |
| `src/App.tsx`, `src/screens/Today.tsx`, `src/screens/Plan.tsx` | "+ Plan a session"; create / start wiring; Today card preview |
| `src/components/SessionAction.tsx` | planned log: START SESSION + "Edit the plan" |
| `src/components/workout/WorkoutScreen.tsx`, `LiftingWorkout.tsx`, `HyroxWorkout.tsx`, `src/styles/workout.css` | planning mode |
| `resilio/core/applink/logs.py` | `week_signals` skips `planned` |
| tests | `logs.test.ts`, `plan.test.ts`, `planview.test.ts`, `logview.test.ts`, `tests/unit/test_applink.py`, `e2e/plan-ahead.spec.ts` |

---

### Task 1: status `planned` (migration, type, coach)

**Security flag:** `none` (RLS unchanged; one check constraint).

- [x] **Step 1: failing pytest** in `tests/unit/test_applink.py` (copy the log dict shape the file's `week_signals` tests use):

```python
def test_week_signals_ignore_self_planned_sessions():
    logs = [{"id": "x_p", "planned_session_id": None, "date": "2026-12-02", "kind": "strength", "title": "Push",
             "status": "planned", "flag_for_coach": True, "notes": "plan note", "payload": {}, "deleted": False}]
    sig = week_signals(logs, date(2026, 11, 30), date(2026, 12, 6))
    assert (sig.missed, sig.flagged, sig.notes, sig.done_planned_ids) == ([], [], [], [])
```

- [x] **Step 2:** `poetry run pytest tests/unit/test_applink.py -q` → FAIL (note/flag listed).
- [x] **Step 3:** in `week_signals`, skip it with the deleted check: `if log.get("deleted") or log.get("status") == "planned" or not (start <= d <= end): continue`; docstring: "Self-planned sessions (status `planned`) are the athlete's intentions, not events: skipped."
- [x] **Step 4:** pytest PASS (whole `tests/unit/test_applink.py`).
- [x] **Step 5: migration** `apps/hyrox/supabase/migrations/20261223000000_planned_status.sql`:

```sql
-- A session the athlete plans for a later day (BASE "+ Plan a session"): status 'planned' until START.
alter table public.session_logs drop constraint session_logs_status_check;
alter table public.session_logs add constraint session_logs_status_check
  check (status in ('planned', 'in_progress', 'done', 'missed'));
```

Apply locally only: `npx supabase migration up` from `apps/hyrox` (CLI v3 targets the local stack; never `--remote` here).
- [x] **Step 6:** `src/lib/types.ts`: `export type LogStatus = "planned" | "in_progress" | "done" | "missed";` and in `SessionRef`: `/** An unplanned log the athlete planned ahead (status planned). */ byYou?: boolean;`. `pnpm tsc --noEmit` from `apps/hyrox`; fix any exhaustive `Record<LogStatus, …>` it reports.
- [x] **Step 7: commit** `feat: session status 'planned' (migration, coach ignores it)`.

### Task 2: lib — create, start, rounds, status readers

**Files:** `src/lib/logs.ts`, `plan.ts`, `planview.ts`, `logview.ts`, `syncview.ts` + their tests.

- [x] **Step 1: failing tests** (`logs.test.ts`):

```ts
describe("plan ahead", () => {
  it("newSelfPlan: planned, not started, on its day, named", () => {
    const l = newSelfPlan("2026-12-03", "x_p", T0, "strength", "Push");
    expect(l).toMatchObject({ id: "x_p", date: "2026-12-03", status: "planned", started_at: null, planned_session_id: null,
      kind: "strength", title: "Push", payload: { exercises: [] } });
    expect(newSelfPlan("2026-12-03", "x_h", T0, "hyrox", " ").title).toBe("Extra HYROX session");
  });

  it("startPlanned: targets become placeholders, values cleared, in progress today", () => {
    let l = addExercise(newSelfPlan("2026-12-03", "x_p", T0, "strength", "Push"), "Goblet Squat", LAST, T0);
    l = updateSet(l, 0, 0, { weight_kg: 24, reps: 10 }, T0);
    const s = startPlanned(l, T1, "2026-12-01");
    expect(s).toMatchObject({ status: "in_progress", started_at: T1, date: "2026-12-01" });
    expect(s.payload.exercises![0].sets[0]).toMatchObject({ weight_kg: null, reps: null, done: false, ph: { weight_kg: 24, reps: 10 } });
    // a set with nothing typed keeps its placeholder from history
    expect(s.payload.exercises![0].sets[1].ph).toEqual(l.payload.exercises![0].sets[1].ph);
  });

  it("startPlanned on a HYROX plan: kg / metres / reps targets become placeholders", () => {
    let l = addItem(newSelfPlan("2026-12-03", "x_h", T0, "hyrox", ""), "Wall balls", T0);
    l = updateItem(l, 0, { weight_kg: 6, reps: 100 }, T0);
    const it = startPlanned(l, T1, "2026-12-03").payload.items![0];
    expect(it).toMatchObject({ weight_kg: null, reps: null, done: false, duration_seconds: null, ph: { weight_kg: 6, reps: 100 } });
  });

  it("repeatRounds copies round 1 into rounds 2..n and back down", () => {
    let l = addItem(addItem(newSelfPlan("2026-12-03", "x_h", T0, "hyrox", ""), "Run", T0), "Wall balls", T0);
    l = repeatRounds(l, 3, T1);
    expect(l.payload.items!.map((x) => [x.round, x.label, x.segment_index])).toEqual([
      [1, "Run", 0], [1, "Wall balls", 1], [2, "Run", 2], [2, "Wall balls", 3], [3, "Run", 4], [3, "Wall balls", 5]]);
    expect(repeatRounds(l, 1, T1).payload.items!.map((x) => x.round)).toEqual([1, 1]);
  });
});
```

(`addExercise`'s second argument may be a string; `updateSet` / `updateItem` / `addItem` already exist — use their real signatures.)

`plan.test.ts`: a `planned` unplanned log is listed with `byYou: true` and its title; `statusOf` gives `"planned"`.
`planview.test.ts`: `sessionMeta` of a `byYou` ref → `"Planned by you"`; `sessionResult` of a planned log → `null`; `selfPreview(log)` → rows `[{ name: "Goblet Squat", target: "2 × 10 @ 24 kg" }]`-style (sets count × reps @ kg from the typed values, else placeholders) with `more` when > 4 exercises; HYROX → station rows `"Wall balls"` / `"6 kg · 100 reps"`, and a `"× 3 rounds"` line when rounds > 1.
`logview.test.ts`: `weekGroups` leaves a planned log out; `logMeta` of planned → `"Planned"`.

- [x] **Step 2:** `pnpm vitest run` → those FAIL.
- [x] **Step 3: implement**
  - `logs.ts`:
    - `newSelfPlan(date, id, now, kind: "strength" | "hyrox", name: string)` = `newExtraLog(date, id, now, kind)` with `status: "planned"`, `started_at: null`, `title: name.trim() || <extra title>`.
    - `startPlanned(l, now, today)` (via `edit`): sets → `ph = { weight_kg: s.weight_kg ?? s.ph?.weight_kg ?? null, reps: s.reps ?? s.ph?.reps ?? null, duration_seconds: s.duration_seconds ?? s.ph?.duration_seconds ?? null }`, values null, `done: false`; items → `ph = { weight_kg: x.weight_kg ?? x.ph.weight_kg, reps: x.reps ?? x.ph.reps, distance_meters: x.distance_meters ?? x.ph.distance_meters }`, values and `duration_seconds` null, `done: false`; `status = "in_progress"`, `started_at = now`, `ended_at = null`, `date = today`. Returns `l` unchanged when its status is not `planned`.
    - `repeatRounds(l, n, now)`: keep prep items and round-1 items, drop rounds > 1, append copies of round-1 items for rounds 2..n (`done: false`, values kept as targets), renumber `segment_index` over the round items in order. `n` clamped to 1..10.
  - `plan.ts` `sessionsOn`: unplanned row gets `byYou: l.status === "planned"`.
  - `planview.ts`: `sessionMeta`: `if (!p && s.byYou) return [...time, "Planned by you"].join(" · ")` before the extra-run / extra-session line; `sessionResult`: `if (l.status === "planned") return null;`; new `selfPreview(l: SessionLog): { rows: PreviewRow[]; more: string }` (same `PreviewRow` as `todayPreview`, max 4 rows, `more` = "+ N more").
  - `logview.ts`: `weekGroups` list filter adds `l.status !== "planned"` (the Log tab is what happened); `logMeta`: `if (l.status === "planned") return "Planned";`.
  - `syncview.ts`: `l.status === "planned" ? " · planned" :` before the in-progress fallback.
- [x] **Step 4:** `pnpm vitest run && pnpm tsc --noEmit` PASS.
- [x] **Step 5: commit** `feat(app): planned sessions in the lib (create, start, rounds, readers)`.

### Task 3: UI — create, show, start

- [x] **Step 1: `src/components/PlanSheet.tsx`** (Sheet2, label "Plan a session"): title "Plan a session", sub "Build it now, START it on the day. The coach sees it once it's done."; radio group "Day" = 14 days from today (`addDays`, label like MoveSheet: "Tue 1 Dec", tag TODAY), reuse `.move-days` / `.mday` classes in a horizontal scroller or the same list; radio group "Session type" LIFTING / HYROX (reuse `.kinds2` buttons, 2 of them); optional text input aria-label "Name (optional)", placeholder "e.g. Push"; buttons CANCEL / PLAN IT (disabled until a day is picked; default day = the `day` prop when ≥ today, else today). `onPlan(date, kind, name)`.
- [x] **Step 2: App.tsx**: state `planOpen` + `planDay`; `planAhead = (date, kind, name) => { const l = newSelfPlan(date, \`x_${crypto.randomUUID()}\`, nowIso(), kind, name); save(l); setPlanOpen(false); setOpen({ id: l.id, draft: null }); window.scrollTo(0, 0); }`. In `openRef`, before the existing `if (cur)` return: `if (cur?.status === "planned" && start) { const s2 = startPlanned(cur, nowIso(), today); save(s2); setOpen({ id: s2.id, draft: null }); return; }`. Today gets `onPlan={() => { setPlanDay(today); setPlanOpen(true); }}`; Plan gets `onPlan={(d) => { setPlanDay(d); setPlanOpen(true); }}` (week view: day of the row tapped is not needed; pass `ui.day`).
- [x] **Step 3: Today.tsx**: under "+ Log an extra session": `<button className="dashed lg" onClick={onPlan}>+ Plan a session</button>`. `Card`: for `s.byYou` use `selfPreview(logs[s.logId])` rows (read `logs` from `useApp`).
- [x] **Step 4: Plan.tsx**: below the week `days` list and the month `dayblock`: `<button className="dashed lg" onClick={() => onPlan(ui.day < today ? today : ui.day)}>+ Plan a session</button>`.
- [x] **Step 5: SessionAction.tsx**: after the done/missed branch: `if (log?.status === "planned") return <><button className="btn-start" onClick={() => onStart(s)}><Icon name="start" …/>START SESSION</button><button className="quiet-link" onClick={() => onOpen(s)}>Edit the plan</button></>;` (no "Mark as missed": an unstarted self-plan just stays planned).
- [x] **Step 6:** `pnpm vitest run && pnpm tsc --noEmit && pnpm build` PASS; commit `feat(app): plan a session ahead: sheet, Today / Plan rows, START`.

### Task 4: UI — planning mode in the workout screen

`const planning = log.status === "planned"` in WorkoutScreen, passed to LiftingWorkout / HyroxWorkout.

- [x] **Step 1: WorkoutScreen**: when planning, the header shows ⌄ (closes, `onLeave`), name + `Planned for <dayLabel(log.date)>` instead of the clock, and a `DONE` button (`btn-finish`, closes: edits are already saved) instead of FINISH; no progress bar; the bottom quiet button reads "Delete this plan" → ConfirmSheet "Delete this plan?" / "It is removed from <day>." KEEP / DELETE → `discardLog`. No RestBar2, no FinishSheet.
- [x] **Step 2: LiftingWorkout** `planning` prop: ExerciseCard grid without the COMPLETE / TIME-button column (`sgrid plan` / `sgrid band plan` classes: `36px 1fr 1fr` / `36px 1fr`); a timed exercise gets a `NumInput` "seconds" (aria-label `${name} seconds`, value `duration_seconds`) in the REPS place; no PR badge; header row SET · KG · REPS (or SECONDS). Add / replace / remove / move / ± set stay.
- [x] **Step 3: HyroxWorkout** `planning` prop: StationCard without the TIME column (`repeat(cols, 1fr)`); PrepCard shows name + target only; the "Add a station" form shows (already: no `planned_session_id`); a "Rounds" `NumInput` (aria-label "Rounds", value = highest round, min 1) above the add form → `repeatRounds`. Rows of later rounds read-only copies (tap opens them, editable as targets).
- [x] **Step 4: CSS** `src/styles/workout.css` inside the existing layer: `.sgrid.plan { grid-template-columns: 36px minmax(0, 1fr) minmax(0, 1fr); } .sgrid.band.plan { grid-template-columns: 36px minmax(0, 1fr); }` and `.wk-plan-day` (same font as `.wk-clock`, `color: var(--text-3)`, smaller).
- [x] **Step 5:** `pnpm vitest run && pnpm tsc --noEmit && pnpm build`; commit `feat(app): planning mode in the workout screen`.

### Task 5: e2e

`e2e/plan-ahead.spec.ts` (local stack; `npx supabase migration up` first; clock 2026-12-01 09:00 like run-actions; cleanup `session_logs?source=in.(app,strava)`):

- [x] **Step 1:** test "plan a lifting session for Thursday, edit it, START it today":
  1. Today → "+ Plan a session" → pick "Thu 3 Dec", LIFTING, name "Push", PLAN IT → planning screen ("Planned for Thu 3 Dec", DONE, no FINISH, no ✓ buttons).
  2. + Add exercise → pick "Goblet Squat" (seed `exercise_bank` like picker.spec or type a custom name) → type kg 24, reps 10 in set 1 → DONE.
  3. DB row: `status planned`, `date 2026-12-03`, `started_at null`, set 1 `weight_kg 24`.
  4. Plan tab → Thu row "Push" meta "Planned by you" → detail → START SESSION → workout clock runs, set 1 placeholders "24" / "10", values empty; DB `status in_progress`, `date 2026-12-01`, set 1 `ph.weight_kg 24`.
- [x] **Step 2:** test "HYROX plan with 2 rounds; delete it": "+ Plan a session" (today) → HYROX → add Run + Wall balls, Rounds 2 → DONE → Today card lists the stations and "START SESSION" + "Edit the plan" (no "Mark as missed") → Edit the plan → "Delete this plan" → DELETE → gone from Today; DB row `deleted true`. Log tab never listed it.
- [x] **Step 3:** run `pnpm e2e e2e/plan-ahead.spec.ts e2e/workout.spec.ts e2e/extra-run.spec.ts e2e/picker.spec.ts` → the new ones PASS; old failures only the five known ones (history.spec:10, :63, offline-sync.spec:35, workout.spec:31, :227) if they show.
- [x] **Step 4:** commit `test(app): e2e for planning a session ahead`.

### Task 6: production migration, preview, iPhone

- [x] **Step 1:** `npx supabase db push --remote` from `apps/hyrox` (applies only `20261223000000_planned_status.sql`; the live app never writes `planned`, so it is safe before the merge). Check: `npx supabase migration list --remote` shows it applied.
- [x] **Step 2:** push the branch, compare `git ls-remote` with HEAD; new preview URL; bundle has the prod Supabase URL.
- [ ] **Step 3: STOP** — athlete: plan a lifting session for tomorrow (picker + targets), see it on Plan / Today's Tomorrow row, edit it, START it; plan a HYROX session with rounds and delete one. Then the final whole-branch review and the PR.
