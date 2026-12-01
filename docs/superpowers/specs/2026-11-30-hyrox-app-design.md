# HYROX training app (v1+) — design

Status: scope approved by the athlete (2026-11-30). Phases V1–V5; this doc fixes the
architecture for all of them and details V1.

## Goal

An iPhone home-screen web app (PWA) that shows the plan the Resilio coach writes and records
what actually happened. It replaces Hevy (gym logging) and Google Calendar (plan view). Strava
stays the source for runs (Garmin Forerunner 55 → Strava).

Ground rules:

- The coach is the only planner. The app never creates or edits planned sessions. It records
  done / missed / in progress, sets, station times, RPE, notes, "flag for coach".
- UX reference: `apps/hyrox-v0/index.html` (same screens, flows, look). Lean: one tap to start
  today's session, targets ≥ 44 px, usable with sweaty hands.
- Coach side (Python) reads/writes the app data over Supabase REST with the service-role key from
  `config/secrets.local.yaml` (gitignored), unattended, no browser.

## Architecture

```
iPhone PWA (apps/hyrox, Vercel)          Supabase (free tier)               Coach (Python, laptop)
  React + IndexedDB cache + outbox  <->   Postgres + RLS + Auth (email)  <->  resilio app push / lift sync (V2)
                                          Edge Function strava-sync (V3) <->  Strava API
```

- `apps/hyrox` = `@resilio/hyrox` in the pnpm workspace. Vite 7 + React 19 + TypeScript +
  Tailwind v4 + `vite-plugin-pwa` (generateSW). Fonts self-hosted (`@fontsource`) so the shell
  works offline. Colour tokens live in `apps/hyrox/src/styles/tokens.css` (v0 palette, light/dark);
  this app does not use `packages/design-tokens` because it keeps the v0 look on purpose.
- Supabase project `hyrox` (free, ca-central-1): schema in `apps/hyrox/supabase/migrations/*.sql`,
  applied with the linked Supabase CLI (`SUPABASE_DB_PASSWORD=… supabase db push --remote`; RLS
  smoke via `supabase db query --remote -f supabase/tests/rls_smoke.sql`). Keys: URL + publishable
  key go to the frontend (public by design, RLS protects data). `config/secrets.local.yaml` →
  `hyrox_app.{project_ref, db_password, supabase_url, anon_key, service_role_key, athlete_email,
  athlete_name}`; the secret key and DB password never reach the frontend or git.
  `supabase projects api-keys` masks the secret key unless `--reveal` is passed.
- Vercel Hobby project `hyrox`, root `apps/hyrox`, built from GitHub (`vercel.json` installs only
  this package). Env: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. SPA rewrite; `sw.js` served
  no-cache. Never `vercel deploy` from the repo root (it would upload `data/`).
- Auth setting set by hand in the dashboard: sign-ups off. `supabase config push` is not used: it
  would also change MFA, storage and SMS settings.

## Auth

Supabase **email + password** (changed 2026-11-30 from an email code). Why not email: Supabase
only lets you edit the email template once a custom mail server (SMTP) is configured, and its
default email holds only a link. On iOS a home-screen app has its own storage, separate from
Safari, so a link tapped in Mail logs Safari in, not the installed app. A password needs no email,
no mail server and has no email rate limit. The session is stored and refreshed silently, so login
is once per device.

- The password is set on the coach's PC with `pnpm --filter @resilio/hyrox set-password` (hidden
  prompt, sent to Supabase's admin API with the service-role key; never in chat or git).
- Sign-ups are closed ("Allow new users to sign up" off in the dashboard). The seed script creates
  the auth user for the athlete's email and links it to `athletes.auth_user_id`.
- Offline with a stored session: the app opens from cache and queues writes; it never forces a
  login because the network is down.

## Data model (migration `0001_init.sql`)

All tables in `public`, RLS on, `athlete_id` on every row.

| Table | Key | Columns | Notes |
|---|---|---|---|
| `athletes` | `id uuid` | `auth_user_id uuid unique → auth.users`, `name`, `created_at` | One row now; teammate in V5 |
| `plan_meta` | `athlete_id` | `plan_id`, `goal jsonb`, `phases jsonb`, `updated_at` | The current plan |
| `plan_weeks` | `(athlete_id, plan_id, week_number)` | `start_date`, `end_date`, `phase`, `target_volume_km`, `is_recovery_week`, `notes`, `updated_at` | Weeks without sessions show "not generated yet" |
| `plan_sessions` | `(athlete_id, id)` | `plan_id`, `week_number`, `date`, `kind run/strength/hyrox`, `title`, `time_of_day`, `payload jsonb`, `updated_at` | `id` = coach id (`w_…`, `s_…`, `h_…`); `payload` = coach session object as-is |
| `session_logs` | `(athlete_id, id)` | `planned_session_id text null`, `date`, `kind`, `title`, `status in_progress/done/missed`, `started_at`, `ended_at`, `rpe 1–10`, `notes`, `flag_for_coach`, `source app/hevy/strava`, `payload jsonb`, `deleted`, `updated_at` | See below |
| `app_feedback` | `id uuid` | `athlete_id`, `text`, `screen`, `created_at` | The ✎ button |

`session_logs` rules:

- Deterministic ids so two offline devices never create duplicates: planned session →
  `log_<planned_id>`; extra session → `x_<uuid>`; Hevy import → `hevy_<hevy workout id>`.
- No foreign key from `planned_session_id` to `plan_sessions`: the coach may regenerate a week,
  logs must survive.
- Last-write-wins on `updated_at` (set by the client at edit time). A `BEFORE UPDATE` trigger
  skips any update older than the stored row, so a stale outbox flush never overwrites newer data.
- "Discard log" = soft delete (`deleted = true`), so the delete syncs through the outbox too.
- `payload` by kind (Hevy field names so the coach's lifting maths keeps working in V2):
  - strength: `{duration_seconds, exercises:[{template_id, title, section, added?, target?, sets:[{type, weight_kg, reps, duration_seconds, distance_meters, done, ph}]}]}`
    (`duration_seconds` = whole workout, Start → Finish; `section` = warmup | main | cooldown;
    `target` = planned prescription copied for display; `done` = set timer stopped; `ph` =
    scheduled values; `weight_kg = null` = bodyweight, like Hevy)
  - hyrox: `{items:[{round, segment_index, segment_type, station, label, weight_kg, reps, distance_meters, duration_seconds, done}]}`
  - run: `{distance_km, duration_seconds}` (Strava fills it in V3)
  - missed: `{}` (reason in `notes`, `flag_for_coach = true`)

RLS: helper `public.my_athlete_ids()` (security definer, ids where `auth_user_id = auth.uid()`).
`athletes` and plan tables: select own. `session_logs`: select, insert, update own (no delete).
`app_feedback`: insert + select own. The coach uses the service role (bypasses RLS).

## Frontend (V1)

Screens ported from v0: **Today** (goal countdown, phase bar, today's sessions with
Start/Resume/View + Missed, extra session, tomorrow), **Plan** (week view, prev/next,
done/planned count, "not generated yet"), **Log** (strength sets grid with per-set stopwatch,
✓ ticks, "last time", add/remove set/exercise; HYROX rounds × stations with stopwatch; run
distance/time; RPE, notes, flag, finish, discard), **History** (all logs incl. Hevy imports),
**✎ app note** sheet, **rest timer** bar (starts on tick, −15/+15/skip, beep), screen wake lock.
Plus a **Sign in** screen (email → code). The v0 "Copy all logs (JSON)" button is dropped (data
lives in Supabase now).

Changes from the athlete's v0 workout review (2026-11-30), overriding v0:

- **Blocks**: Warm-up / Workout / Cool-down. Section = the coach's `section` if present, else
  inferred (kind `mobility` or notes "Warm-up…" → warm-up; kind `cooldown` or notes "Cool-down…" →
  cool-down; else workout). Empty blocks hidden, except Cool-down (always, to log stretching) and
  Workout in an extra session. Each block has its own "+ Add exercise".
- **Workout clock**: sticky at the top of the log, from `started_at` (set by the Start tap; a
  preview opened from Plan starts at the first action), so locking the phone doesn't matter. Stops
  at Finish; `payload.duration_seconds` saved. Runs have no clock (the watch times them).
- **One control per set**: ▶ (planned time shown for timed work) → ■ running → final time = done,
  rest timer starts. Tapping a done set asks "Undo this set?". No separate ✓.
- **Empty = planned**: on stop, empty kg / reps take the scheduled value; fields stay editable.
- **Bodyweight**: no planned load and no history → "BW" placeholder, saved as `weight_kg = null`;
  a typed number is added weight.
- **Placeholders** rounded to 0.5 kg (Hevy history holds lb-converted floats).
- **Extra session**: choose Gym or HYROX; an extra HYROX session adds stations from a list.

Module layout (`apps/hyrox/src`):

- `lib/types.ts` — plan, session, log types.
- `lib/dates.ts` — local ISO dates, labels (pure).
- `lib/plan.ts` — sessions for a day / week, status, target text (pure, from v0).
- `lib/logs.ts` — new log from a planned session, set/station edits, "last time" index built from
  all strength logs (Hevy + app) by `template_id` (pure).
- `lib/store.ts` — IndexedDB (`idb`): cached plan, logs, outbox.
- `lib/sync.ts` — pull (plan + logs), merge with pending outbox (local pending wins), push outbox
  (upsert, coalesced per log id, retry on `online` / visibility / 30 s timer).
- `lib/supabase.ts` — client from `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`.
- `state/` — one React context with plan, logs, sync status; `screens/`, `components/`.

Offline: the service worker precaches shell + fonts. Boot reads IndexedDB first and renders;
the network refresh follows. Every edit: update state → write IndexedDB log + outbox entry →
debounced flush. Sync dot: Saved / Saving… / Offline, saved on this phone / Not saved, retrying.

## Seed (V1, one-off)

`apps/hyrox/scripts/seed.ts` (Node, `pnpm --filter @resilio/hyrox seed`):

1. Read `config/secrets.local.yaml` → `hyrox_app.{supabase_url, service_role_key, athlete_email, athlete_name}`.
2. Create/find the auth user for the email (admin API, email confirmed) and the `athletes` row.
3. Load `apps/hyrox-v0/export/plan.json` → `plan_meta`, `plan_weeks`, `plan_sessions`.
4. Load every `data/lifting/workouts/**/*.yaml` → `session_logs` (`source=hevy`, `status=done`,
   date = local date of `start_time`).
5. If `apps/hyrox-v0/export/v0_logs.json` exists (`{logs, feedback, import_notes}` or a bare
   array), map v0 logs → `session_logs` (`source=app`) with the athlete's rules: empty kg / reps
   on a done set = scheduled value, kg equal to the unrounded Hevy placeholder → 0.5 kg, stopwatch
   < 3 s dropped (accidental tap), sections inferred; v0 notes → `app_feedback`.
6. Idempotent (upserts); prints counts.

## Later phases (fixed here, built later)

- **V2 coach link**: `resilio app push --week N` upserts plan_meta/weeks/sessions (called from
  weekly-plan-apply and the weekly automation next to `calendar sync`); `resilio lift sync` reads
  `session_logs` (source=app, kind=strength, status=done) and writes `data/lifting/workouts`
  YAML; `lift push` / Hevy writes kept behind a flag. CLAUDE.md "Lifting (Hevy)" updated. Tests
  both ways. **weekly-plan-generate emits `section: warmup|main|cooldown` on every exercise and
  plans a cool-down** in each strength session (the app's inference then becomes the fallback).
  `lift sync` keeps `section` and `payload.duration_seconds` when writing workouts.
  **Warm-up and cool-down as structured items (decided 2026-11-30, UI review):** the coach writes
  them as items, not inside the session note, for lifting (exercises with `section`) and HYROX
  (`warmup` / `cooldown` segment lists next to the rounds), so the app shows the WARM-UP and
  COOL-DOWN sections of design 07. Until then the app shows rounds only and never invents them.
  **Built 2026-12-01 (branch feat/hyrox-app-v2):**
  - `resilio app push --week N | --all [--from-json F] [--dry-run]` (`resilio/core/applink/`): plan_meta
    (goal + `race_run_pace` "m:ss", only for a Singles goal: the pace table has no Doubles data),
    every plan_weeks row, the week's sessions; sessions no longer planned in a pushed week are deleted,
    rows of an older plan_id too; logs never touched. Called by weekly-plan-apply (step 3.4) and by
    `weekly_gate.py finalize` next to the calendar sync (also after a roll back).
  - `resilio lift sync` = app logs (source=app, kind=strength, status=done) → `data/lifting/workouts`
    as `log_<id>.yaml` / `x_<uuid>.yaml` with `source: app`, `section`, `duration_seconds`; only done
    sets; a discarded/reopened log removes its file. Hevy behind `lifting.hevy_enabled` (false):
    `lift push` and `lift templates sync` refuse; a Hevy full sync never deletes app files.
  - Moved up from V3: `resilio app signals` + the gate. Missed / flagged / noted app sessions of last
    week go to `context.json` → `app` and the coach prompt; app done/missed marks win in the
    missed-sessions count. Only a *flagged* session whose note has a health word blocks the run
    (an unflagged "No pain" note must not stop it; the coach reads every note).
  - HYROX `warmup` / `cooldown` are lists of items `{title, duration_seconds?, distance_m?, reps?,
    intensity?, notes?}` (not station segments: design 07 shows "Air bike + mobility · easy · 10:00").
    The app logs them as items with `section` (round 0), timed, no KG/REPS, no rest bar.
  - Dry runs push the generated week as a preview, or for real to a staging login when
    `RESILIO_APP_STAGING_EMAIL` is set.
- **V3 Strava + flags**: Edge Function `strava-sync` (refresh token as a Supabase secret) called
  on app open; matches a Strava run on the same day to the planned run, writes a `source=strava`
  log with km/time/pace. `resilio app flags --week N`; weekly_gate puts missed/flagged logs in the
  coach prompt.
  **App wording until then (decided 2026-12-01, UI review):** runs say "Record it on your Forerunner." with
  a LOG RUN button (manual log, V1), and the extra-session sheet says extra runs are recorded on the watch.
  When Strava sync ships: add "It turns done here when the run reaches Strava.", drop LOG RUN, and use the
  design's sheet line "Extra runs need nothing here: they arrive from Strava on their own."
- **V4 progress**: Progress tab + whole-block calendar.
- **V5 Doubles**: blocked on athlete answers (event/date, division, who logs).

## Testing

- Vitest for `lib/` (dates, plan, logs, sync merge/outbox with `fake-indexeddb`).
- `tsc --noEmit` and `vite build` clean.
- RLS checked by `supabase/tests/rls_smoke.sql` run against the project.
- Python suite untouched in V1 (no Python changes).
- Manual gate on iPhone (V1): installed from Safari, log a session in airplane mode, back online
  → synced, "last time" shows Hevy numbers.
