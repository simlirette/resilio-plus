# BASE app: exercise bank, extra run, plan a session ahead — design

Date: 2026-12-22 · Status: approved in conversation, awaiting written-spec review
Scope: `apps/hyrox` (BASE PWA), `resilio/core/applink`, `resilio/core/lifting` (volume), Supabase.

## Goals

1. **Exercise bank + picker.** One bank of exercises (Hevy catalog + the ENDUR exercises the athlete extracted), each with
   muscles and equipment. "+ Add exercise" and "⇄ Replace" open a picker: exercises done before, bank search, or a custom
   name. The coach's weekly muscle-volume count uses the same bank, so ENDUR exercises are counted.
2. **Extra run.** "+ Log an extra session" offers RUN next to LIFTING / HYROX: pick a recent Strava run (Forerunner 55 →
   Garmin → Strava) or type km + time.
3. **Plan a session ahead** (LIFTING + HYROX): build a session for a chosen day, see it on Today / Plan, START it later
   with the targets filled in.

## Non-goals

- No writes to Hevy (Hevy is off; the app is the only logger). Hevy ids are kept only where Hevy already has the exercise.
- No exercise instructions, videos or images in the bank.
- Planning runs yourself; the coach planning around self-planned sessions before they are done.
- Warm-up drills and stretching / mobility / foam rolling never count toward muscle volume.

## 1. Exercise bank

### Content and naming (athlete decisions)

- Sources: the coach's Hevy catalog (`data/lifting/exercise_templates.yaml`, synced 2026-12-22) and the ENDUR exercises
  used in the extract (`docs/training_books/hyrox/endur-roncevic/raw`, git-ignored).
- **ENDUR names win.** When an ENDUR exercise is the same as a Hevy exercise, the bank entry takes the ENDUR name and keeps
  the Hevy id; the Hevy title becomes a search alias.
- **Equipment suffix:** when Hevy has several equipment versions of a movement, the name carries the equipment in brackets
  (e.g. "Overhead Press (Dumbbell)") so a plain name never hides a different tool.
- **One name per exercise.** Names are compared after normalising case, plurals, hyphens and spaces; every merge and every
  remaining near pair is listed in a reviewed file. The build fails on a near-duplicate pair that is not in that file.
- **ENDUR exercises are never merged with each other**, except the families the athlete confirmed: Run (run, easy, progressive,
  tempo, trail, strides), Row, Bike, SkiErg, Walk. The kind of effort lives in the session, not in the exercise.
- Hevy exercises with no ENDUR counterpart keep their Hevy title.

### Data model

`data/lifting/exercise_bank.json` (git-ignored, built on the PC) and Supabase table `exercise_bank` hold the same rows:

| field | meaning |
|---|---|
| `id` | Hevy template id when Hevy has the exercise, else `b_<slug-of-name>` (stable) |
| `name` | display name (unique) |
| `aliases` | other names that find it (Hevy title, merged ENDUR names) |
| `primary_muscle` | Hevy muscle vocabulary (`quadriceps`, `upper_back`, …) or null |
| `other_muscles` | same vocabulary |
| `equipment` | labels (Dumbbells, Sled, …) |
| `kind` | `strength` · `cardio` · `warmup` · `mobility` — only `strength` counts toward volume |

ENDUR muscles are converted to the Hevy vocabulary by a fixed table (Quadriceps→quadriceps, Abs/Obliques→abdominals,
Back→upper_back, Hamstring→hamstrings, LegFront→quadriceps, LegBack→hamstrings, Shoulder→shoulders, …). Obvious ENDUR
muscle errors found in review (e.g. biceps on push movements) are corrected in the reviewed file.

### Build and publish (PC)

- `resilio app bank build`: reads the Hevy catalog, the ENDUR raw catalogs and `data/lifting/exercise_bank_review.yaml`
  (merges, links ENDUR→Hevy id, kind for warm-up / mobility, muscle corrections); writes `exercise_bank.json`; fails on an
  unreviewed near-duplicate or an unknown muscle.
- `resilio app bank push`: upserts the rows into Supabase with the service-role key (same client as `app push`); removes rows
  no longer in the file.
- Table: RLS read for the signed-in athlete, no app writes.

### Coach side

- The lifting catalog used by `lift volume`, `lift adherence` and the validator = Hevy catalog **plus** bank rows (bank name and
  muscles win for the same id). Lookup by template id, then by normalised name / alias; unknown stays "unmapped" as today.
- `kind` other than `strength` → no muscle group (not counted), like cardio / full-body Hevy exercises today.
- `app push` writes bank names for planned exercises whose id is in the bank, so plan, picker and history use one name.

### App side

- Boot: fetch `exercise_bank` after the plan; cache in local storage; offline uses the cache. Bank unavailable → picker shows
  history + custom only.
- The bank replaces `src/lib/muscles.json` (primary muscle by id) for the station board / consistency muscle sets;
  `scripts/gen-muscles.py` is retired.
- **Picker sheet** (one component, used by "+ Add exercise" and "⇄ Replace"): search field; sections
  1) *Done before* — exercises in the history (by id; past custom names matched to the bank by name / alias), last top set;
  2) *Bank* — matches with muscles · equipment; 3) *Add "<typed>" as custom* when no exact match.
  Picking a bank exercise sets `template_id` = bank id and `title` = bank name; kg placeholder from history as today.

## 2. Extra run

- `ExtraSheet`: third choice RUN; the "Extra runs aren't logged here" note is removed.
- `newExtraLog(..., "run")` creates a `kind = run` extra log; the run screen offers the existing LOG flow: Strava pick
  (`strava` Edge Function, recent runs) or km + time by hand.
- Coach: training load already comes from Strava sync; the app log is history only, so nothing is counted twice. A Strava run
  attached to one log cannot be attached to another (existing rule).

## 3. Plan a session ahead (LIFTING + HYROX)

- New log status `planned` (migration: `status` check adds `planned`; `LogStatus` adds it).
- "+ Plan a session" (Today / Plan): choose day and kind → the workout screen in planning mode: exercises with sets, reps,
  kg / seconds as **targets** (stored as the set placeholders `ph`), or HYROX stations and rounds. No ticking, no timers.
- Shown on its day on Today and Plan as "Planned by you"; editable and deletable until started.
- START: status → `in_progress`, `started_at` = now, date = today if started on another day; targets become the placeholders
  of the live workout.
- Never started: it stays `planned` on its day; the athlete can delete it.
- Coach / automation: only `done` (and `missed` for coach-planned sessions) are read. Every status reader is checked:
  app views (Today, Plan, log list, history, streak, consistency), `applink/logs.py` (lift sync, signals),
  `weekly_gate.py` precheck. `planned` is ignored for adherence, load and missed counts.

## Failure modes considered

1. New status leaks into consumers written for three statuses → audit of every status reader + tests (critical, covered).
2. Near-duplicate names → normalised compare + reviewed list + failing build check (covered).
3. Bank fetch fails / first launch offline → history + custom still work (accepted).
4. Renaming Hevy-named exercises to ENDUR names changes what past sessions show; ids are unchanged so history and volume
   stay linked (accepted, intended).

## Testing

- Python: bank build (merge rules, ENDUR families, equipment suffix, duplicate check fails, muscle conversion, ids stable);
  volume counts a bank-only exercise and skips warm-up / mobility; `planned` ignored by lift sync, signals, precheck.
- App (vitest): picker ranking (history first, alias search, custom), bank cache fallback, extra run log, planned-log
  transitions (create, edit, START, delete), status readers.
- e2e: add exercise via picker; plan a session and START it.

## Rollout

1. Bank build + review file (athlete checks the merge list) → push → coach volume uses it.
2. App: picker + muscles from bank.
3. Extra run.
4. `planned` migration + plan-ahead screens.
Each step: preview on the iPhone, athlete OK, then the next.

## 4. New session (athlete review of parts 3-4, 2026-12-22) — approved

Leaner entry: **one "+ New session" button** (Today; Plan, opening on the selected day) replaces "+ Log an extra session"
and "+ Plan a session". The sheet asks first **what**, then the rest:

| choice | types | then |
|---|---|---|
| LOG NOW | LIFTING · HYROX · RUN | lifting / HYROX: Empty or a saved session → workout starts now (a saved session's targets are the placeholders). RUN: Strava or by hand (the only way to add a run). |
| PLAN | LIFTING · HYROX | day (today .. +13), Empty or a saved session, optional name → planning screen (copy, editable) → "Planned by you", START (part 3 §3 unchanged). |
| CREATE | LIFTING · HYROX | name (required) → the planning screen as editor of a **saved session** ("My sessions"); the CREATE step lists the saved sessions to edit; delete from the editor. |

- A saved session = row of new table `session_templates` (athlete_id, id `t_<uuid>`, kind strength|hyrox, title, payload jsonb
  same shape as a log payload with targets as values, deleted, updated_at LWW, created_at); RLS own rows (select / insert /
  update), cached in IndexedDB kv and synced through the outbox like `session_overrides`.
- Using one makes a **copy** (a planned or live log): later edits or deletion of the saved session never change those logs.
- Coach / automation never read `session_templates`.
- Next PR (separate design): HYROX warm-up / cool-down, exercise bank in HYROX sessions, every ENDUR session format.
