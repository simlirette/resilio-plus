# Part 5: one "New session" (log now · plan · create) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-optimized:subagent-driven-development (recommended) or superpowers-optimized:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the two entry buttons with one "+ New session" sheet (LOG NOW · PLAN · CREATE) and add reusable saved sessions.
**Architecture:** Saved sessions live in `session_templates` (synced like `session_overrides`: kv cache + outbox type `template`, LWW). A template is edited in the existing planning screen through an adapter (`templateAsLog` / `logToTemplate`); using one copies its payload into a new planned log (`fromTemplate`), which LOG NOW starts at once with `startPlanned`. `ExtraSheet` and `PlanSheet` are replaced by `NewSessionSheet`.
**Tech Stack:** React 19 + TS, vitest, Playwright, Supabase migration.
**Assumptions:**
- Assumes one athlete per login (RLS via `my_athlete_ids()`) — will NOT share saved sessions between athletes.
- Assumes copy semantics — will NOT update planned / done sessions when their saved session changes.
- Assumes the prod migration (athlete OK) runs before the preview is used — `fetchAll` tolerates the missing table, but saving one would fail sync.

Spec: §4 of `docs/superpowers-optimized/specs/2026-12-22-app-exercise-bank-extra-run-plan-ahead-design.md`.

### Task 1: table + sync (migration, store, sync, remote, AppState)
- [x] Migration `supabase/migrations/20261224000000_session_templates.sql`: table (athlete_id uuid FK athletes on delete cascade, id text, kind check strength|hyrox, title text not null default '', payload jsonb not null default '{}', deleted bool default false, updated_at timestamptz not null default now(), created_at default now(), pk (athlete_id, id)); LWW trigger as `session_overrides_lww`; grants select/insert/update to authenticated, all to service_role; RLS + 3 own-row policies. Apply locally with psql (local history out of step), reload pgrst.
- [x] `types.ts`: `SessionTemplate { id; kind: "strength" | "hyrox"; title; payload: SessionLog["payload"]; deleted; updated_at }`, `TemplateMap`.
- [x] Test first (`sync.test.ts`, fake Remote): a saved template is pushed with `athlete_id` via `upsertTemplates` and dequeued; pull merges remote templates (pending local kept, newer wins) — `mergeTemplates(local, remote, pending)` in `lib/templates.ts` with its own unit test.
- [x] `store.ts`: outbox type `template` (key `tp:<id>`), `getTemplates` / `putTemplates` (kv "templates"), `saveTemplate` (kv + outbox in one tx). `sync.ts`: push `upsertTemplates`; pull merges with `mergeTemplates`, returns `templates`. `supabase.ts`: upsert on `athlete_id,id`; fetch `id,kind,title,payload,deleted,updated_at` (missing table → []). `syncview.outboxLabel`: "Saved session". `AppState`: `templates`, `saveTemplate`.
- [x] vitest + tsc pass; commit.

### Task 2: template lib
- [x] Tests first (`templates.test.ts`): `newTemplate("t_1", "strength", " Push A ", T)` → title trimmed, empty payload; `templateAsLog(t, today)` → planned log shape (id t.id, status planned, planned_session_id null, payload copy); `logToTemplate(t, log, now)` → title/payload/deleted from the edited log; `fromTemplate(t, date, id, now)` → planned log `x_…` with a **deep copy** of the payload (editing the copy leaves `t` unchanged), title = template title; `fromTemplate` + `startPlanned` → targets as placeholders; `templateList(map, kind?)` → not deleted, by title.
- [x] Implement in `src/lib/templates.ts`; commit.

### Task 3: NewSessionSheet + wiring
- [x] `src/components/NewSessionSheet.tsx` (Sheet2 "New session"): step 1 radios LOG NOW · PLAN · CREATE (big buttons, one line of help each); step 2 with ‹ back: NOW → kinds LIFTING/HYROX/RUN, source list ("Empty" + saved sessions of that kind; hidden for RUN), button START / LOG RUN; PLAN → day chips (14, from PlanSheet), kinds LIFTING/HYROX, source list, name (optional, placeholder = template title), PLAN IT; CREATE → kinds, name (required), CREATE, then "MY SESSIONS" rows (both kinds) → edit. Opens on step 1 with the given day.
- [x] `App.tsx`: one `newOpen: { day } | null`; handlers `logNow(kind, tplId)` (run → Strava sheet with `extraRef`; else empty → `newExtraLog` start as now; template → `startPlanned(fromTemplate(...))`), `planAhead(date, kind, name, tplId)` (template → `fromTemplate` + name override), `createTemplate(kind, name)` → save + open editor, `editTemplate(id)`. Editor: `tplOpen: string | null` renders `WorkoutScreen` with `log = templateAsLog(t)` and `commit = (l) => saveTemplate(logToTemplate(t, l, now))`, `template` prop.
- [x] `WorkoutScreen` `template` prop: header sub "Saved session" instead of "Planned for …", hint "Targets for every time you use it. Changes don't touch sessions already planned.", delete "Delete this saved session".
- [x] Today / Plan: one `+ New session` button; delete `ExtraSheet.tsx`, `PlanSheet.tsx` (move `PLAN_DAYS`).
- [x] tsc, vitest, build; commit.

### Task 4: e2e
- [x] Update `extra-run.spec.ts` and `plan-ahead.spec.ts` to open "+ New session" → LOG NOW / PLAN.
- [x] New `e2e/templates.spec.ts`: CREATE "Push A" (lifting) → add exercise, kg 24 reps 10 → DONE → row in `session_templates`; PLAN Thu 3 Dec from "Push A" → planned log with the exercise and kg 24 (copy); edit the template kg 30 → planned log still 24; LOG NOW from "Push A" → workout running, placeholder 30.
- [x] Run new + touched specs; full suite = only the 5 known failures; commit.

### Task 5: prod migration (athlete OK), push, preview, iPhone STOP
