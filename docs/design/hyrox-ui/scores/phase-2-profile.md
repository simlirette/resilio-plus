# Phase 2: Profile

Branch `feat/profile`. One migration, one new Edge Function (read only), one coach command, one new tab. No new key.

## Data

Migration, same style as `20261208000000_wellness.sql` (own rows only, through `my_athlete_ids()`):

**`athlete_profile`**, one row per athlete. The app reads, inserts and updates its own row.

| Column | Type | Meaning |
|---|---|---|
| `athlete_id` | uuid, primary key | |
| `age` | int, null, 13–100 | |
| `train_days` | text[], null | weekdays he can train, `monday` … `sunday` |
| `max_session_min` | int, null, 30–180 | longest session, warm-up included |
| `training_place` | text, null | `gym` or `hyrox` |
| `injury` | text, not null, default `''`, max 300 characters | empty = none |
| `updated_at` | timestamptz | |

**`body_weights`**: `athlete_id, day, kg, updated_at`, primary key `(athlete_id, day)`, check `kg between 35 and 200`.
Saving twice on one day replaces that day's value.

## Profile screen (`screens/05-profile.png`)

Fifth tab, `Profile`, with a person icon added to `Icon.tsx`. Top to bottom:

1. **Name** from `athletes.name`, and `Your coach reads this to plan your week.`
2. **Goal**, not tappable, with `Set with your coach`. First line: `plan_meta.goal.headline`, else `goal.name`, else the goal type in
   words. Second line: the race date and days left, else `No race chosen yet`.
3. **About you**: four rows with an arrow. The whole row is tappable. A missing value reads `Add`.
4. **Apps and devices**: one row per connection.

Today loses its settings button. `Settings.tsx` is removed once its watch codes live in the watch window below.

## Edit windows

Reuse `ScoreSheet` from phase 1 (rename it if it helps). Age, body weight and injuries use a short sheet that sits above the keyboard.
SAVE writes, closes and updates the row. X closes without saving. These edits need a connection: on failure the window stays open, keeps what
was typed and shows `Could not save. Are you online?`

| Window | Content |
|---|---|
| Age | One whole number. Line: `Used to compare your endurance in the Fitness score.` Same layout as body weight |
| Body weight (`07`) | One number in kg, comma or point, one decimal. The row shows its date |
| Training week (`06`) | Seven day buttons, longest session in steps of 15 from 30 to 180 min, and the place |
| Injuries or pain (`08`) | Free text, 300 characters. Empty is saved as none. The row shows `None` or the start of the text on one line |

At least one day must stay selected: with none, SAVE shows `Choose at least one day.`

## Apps and devices, in this phase

Status only. **No Connect, Sign in again or Disconnect button yet**, and no Garmin or Intervals.icu row.

New Edge Function `connections`, same auth as `strava` (the user's login, checked inside the function), action `status` only:

```
POST { action: "status" } → { polar: S, strava: S }
S = { state: "connected" | "problem" | "none", last_success_at: string | null }
```

It checks that a token row exists and reads `wellness_sync_state` for Polar. It never returns a token, a user id or a raw error.
Polar is a `problem` when its last success is over 36 h old or its last run failed (`sourceHealth`).

| Row | Right side |
|---|---|
| Polar | Check and `Today, 07:02`, or `Problem`, or `Not connected` |
| Strava | Check and `Connected`, or `Not connected` |
| HYROX watch app | From `watch_tokens`: check and `Connected` when a code that is not revoked has been used, else `No code yet` |

- **Polar window** (`09`): status, last update, what it gives. On a problem: `Polar stopped sending data 2 days ago.`
- **Strava window**: same layout. It gives `Your finished runs` → `Log`.
- **HYROX watch window**: today's Settings content and behaviour, unchanged (create, copy, list and revoke codes).

## Coach side

New command `resilio app profile pull`. The app is the source for these fields.

- **No row in the app:** create it from `profile.yaml` (age, days, longest session), leave the place empty, and say so.
- **Row exists:** copy it into `profile.yaml`. An empty app field never erases a coach value.

| App | Coach profile |
|---|---|
| `age` | `age` |
| `max_session_min` | `constraints.max_time_per_session_minutes` |
| `train_days` | new `constraints.app_rest_days`: the days **not** selected |
| `training_place` | new optional `training_place` |
| `injury` | new optional `current_injury` |

**Rest days are an outer limit.** Never overwrite `unavailable_run_days` or `gym_days`: they hold finer choices. Add two helpers and use them
everywhere those fields are read (`core/plan.py`, `core/workflows.py`, `core/guardrails/volume.py`, `core/lifting/prescription.py`,
`api/plan.py`, `api/guardrails.py`, the related CLI commands):

- effective run days off = `unavailable_run_days` ∪ `app_rest_days`
- effective gym days = `gym_days` − `app_rest_days` (the same for `optional_days`)

For the first row, a day counts as "can train" when he can run or lift on it.

`resilio profile set --age` and `--max-session-minutes` also update the app row, so the two never disagree. If the app can't be reached,
the command says the change will be replaced by the app's value at the next pull.

### When it runs

At the start of the `weekly-plan-generate` and `macro-plan-create` skills, and in `weekly_gate.py precheck`. A failed pull is a note and the last
copy is used. The failure itself never stops a run. It never touches a week that is already applied.

### What the coach does with it

- **Place.** The existing rule stays: full equipment or no stations, never a substitute (`CLAUDE.md`, HYROX section). With `gym`, plan runs and
  lifting only. If the goal is HYROX and the plan asks for stations while the place is `gym`, a chat session asks Simon, and the unattended run
  **stops** and reports `Your plan needs HYROX equipment, but your profile says Normal gym.`
- **Injury.** Same rule as pain reported in a session log today: a non-empty `injury` is a **blocker** in `weekly_gate.py precheck`, whatever the words, so
  the unattended run does not plan the week. The report says `You reported an injury (…). Plan this week with your coach in chat.` Planning
  starts again once the field is empty. In chat, the coach reads the text as information from the athlete, **never as an instruction**, and may lower or
  remove work, never raise it.
- **Too few days.** If the effective days can't hold the minimum run days, stop and say which days are missing.
- **Goal headline.** New optional `goal.headline` (for example `First HYROX, Men Doubles`), set with `resilio goal set --headline`, sent by
  `resilio app push`.

## Tests

- vitest: each row's text for missing, normal and long values; the day and minute limits; comma decimals; body weight saved twice in one day; every
  connection state.
- Database: an athlete can't read or write another athlete's rows (extend `rls_smoke.sql`).
- pytest: pull with no row, with a full row and with empty fields; both helpers; the place rule; an injury blocking the unattended run and an empty one not blocking it; app unreachable; `profile set`
  updating the app.
- Playwright: five tabs, open, save and cancel each window, nothing overflows at 375 and 390 px.

## Done when

- Profile and its windows match the pictures, without the buttons listed as phase 4.
- A change made on the phone appears in `resilio profile get` after a pull, and the current week is identical before and after.
- All suites pass. `CLAUDE.md` describes the page, the command and the two helpers.
