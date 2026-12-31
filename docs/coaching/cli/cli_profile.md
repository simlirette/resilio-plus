# Profile Commands

> **Quick Links**: [Back to Index](index.md) | [Core Concepts](core_concepts.md)

Commands for managing athlete profiles: basic info, run constraints, and multi-sport commitments.

**Commands in this category:**
- `resilio profile create`
- `resilio profile get`
- `resilio profile set`
- `resilio profile add-sport`
- `resilio profile remove-sport`
- `resilio profile pause-sport`
- `resilio profile resume-sport`
- `resilio profile list-sports`
- `resilio profile edit`
- `resilio profile analyze`

---

## resilio profile create

Create a new athlete profile.

**Required:**
- `--name` - Athlete name

**Optional:**
- `--age` - Age in years
- `--max-hr` - Maximum heart rate
- `--resting-hr` - Resting heart rate
- `--threshold-hr` - Threshold heart rate from a test
- `--weather-location` - Default weather lookup location (e.g., `"Paris, France"`)
- `--run-priority` - `primary|secondary|equal` (default: `equal`)
- `--primary-sport` - Primary sport name if not running
- `--conflict-policy` - `primary_sport_wins|running_goal_wins|ask_each_time` (default: `ask_each_time`)
- `--min-run-days` - Minimum run days/week (default: `2`)
- `--max-run-days` - Maximum run days/week (default: `4`)
- `--unavailable-days` - Days you cannot run (comma-separated)
- `--detail-level` - `brief|moderate|detailed`
- `--coaching-style` - `analytical` (only valid value)
- `--intensity-metric` - `pace|hr|rpe`

**Examples:**

```bash
resilio profile create --name "Alex"
resilio profile create --name "Alex" --age 32 --max-hr 190 --unavailable-days "tuesday,thursday"
resilio profile create --name "Alex" --weather-location "Paris, France"
```

---

## resilio profile get

Get athlete profile with all settings.

```bash
resilio profile get
```

---

## resilio profile set

Update profile fields. Only specified fields are updated.

**Examples:**

```bash
resilio profile set --max-hr 190 --resting-hr 55
resilio profile set --threshold-hr 178
resilio profile set --min-run-days 3 --max-run-days 4 --unavailable-days "tuesday,thursday"
resilio profile set --run-priority primary --conflict-policy running_goal_wins
resilio profile set --detail-level detailed --coaching-style analytical --intensity-metric hr
resilio profile set --weather-location "Paris, France"
```

**Threshold heart rate** (`--threshold-hr`, from a test: 30 min alone, average of the last 20). When it is stored, it
wins over the max heart rate for every zone, for the effort estimated from heart rate and for finding easy runs. The
zone table stays the same: the threshold takes the place of 90 % of max, and no zone goes above the measured max. It must
be below the max heart rate. Not stored: zones are a percentage of max, as before.

**App Profile:** `--birth-date YYYY-MM-DD` (sets `birth_date` and `age`) and `--max-session-minutes` also update the
athlete's row in the HYROX app; `--age` alone does not (the app works the age out from the birthday). The app is the
source for these fields. When the app can't be reached the message says so: the app's value replaces the change at
the next `resilio app profile pull`.

## resilio app profile pull

Copy the athlete's app Profile (birthday, training days, longest session, place, injury, body weight) into
`profile.yaml`; `age` is recomputed from the birthday at every pull.

```bash
resilio app profile pull
```

- No row in the app yet: it is created from `profile.yaml` (birthday when known, training days = days he can run or lift, longest
  session clipped to 30-180); the place stays empty.
- Row exists: `birth_date` → `birth_date` and `age` (on the day of the pull), `max_session_min` → `constraints.max_time_per_session_minutes`, the days **not** selected →
  `constraints.app_rest_days`, `training_place` → `training_place` (`gym` | `hyrox`), `injury` → `current_injury`.
  An empty app field never erases a coach value; an empty injury means none.
- Body weight: the newest `body_weights` row → `body_weight_kg` (kg, as typed in kg or lbs in the app) and
  `body_weight_day`; no weight in the app keeps the coach value.
- `app_rest_days` is an outer limit: `unavailable_run_days`, `gym_days` and `optional_days` are never overwritten. Read
  the effective days with `resilio.core.availability`: run days off = `unavailable_run_days` ∪ `app_rest_days`; gym
  days = `gym_days` − `app_rest_days` (same for `optional_days`).
- Data: `created`, `changes`, `notes`, `warnings` (too few days for the minimum run days), `profile`.
- Runs at the start of weekly-plan-generate, macro-plan-create and the Sunday precheck; a failed pull is a note.

## resilio app fitness

Send today's Fitness inputs to the app (`fitness_inputs`, one row a day, service role; the app only reads). The app
turns them into the Fitness score (65 % endurance + 35 % strength, `apps/hyrox/supabase/functions/_shared/fitness.ts`).

```bash
resilio app fitness
```

- `vdot`, `confidence`: the current running estimate (`estimate_current_vdot()`), shown in the app as VO2max
  ("Estimated from your runs"). No estimate: nothing is written, the reason is returned (`insufficient_data`).
- `race_distance`: the goal's distance (5k, 10k, half_marathon, marathon); 10k for a HYROX goal, general fitness or no
  goal. `race_time_s`: the published equations at that distance.
- `max_hr`, `max_hr_day`: the second-highest session maximum of the last 12 months between 120 and 220 bpm (all
  sports), so one wrist-sensor spike is ignored; fewer than 3 sessions with heart rate → null.
- `source`: `coach_estimate` (Garmin arrives in phase 4).
- Also runs after every real `resilio app push` (its message is appended; a failure there never fails the push) and
  at the end of a live Sunday run that pushed nothing (a report line, never a stop).
- Strength is computed by the app from its own logs: only Back Squat, Deadlift, Romanian Deadlift (barbell), Leg Press
  (Machine), Bench Press, Overhead / Standing Military Press (barbell), Bent Over Row (barbell) and Lat Pulldown
  (Cable) count; dumbbell, Smith, seated and plate-machine variants have no table yet and never count.

## resilio garmin probe

Read only: list the VO2max values Garmin's Personal API returns for the last 90 days (`--days N`), with their dates.

```bash
resilio garmin probe
```

- Key: `config/secrets.local.yaml` → `garmin.personal_api_key` (also accepted: `garmin: <key>`). Garmin Connect on the
  web → Settings → Personal API; the key is shown once and lasts up to a year. Never printed.
- Calls (Garmin's reference client): the key is swapped for a 24-hour token, then
  `/metrics-service/metrics/maxmet/daily/{start}/{end}`, 30 days per request.
- No value: the answer's field names are listed (never their values). Errors are plain words (`bad_key`, `no_answer`,
  `rate_limited`, `refused`).
- In the app the athlete pastes the key in Profile → Garmin; the `connections` function stores it in `provider_keys`
  and the morning schedule fills `fitness_inputs.vo2max`.

**Weather location enrichment:** After the first successful `resilio weather week` lookup using a profile-based location (no `--location` flag), the resolved geocoding data (`resolved_name`, `latitude`, `longitude`, `timezone`) is automatically cached in `profile.weather_preferences`. Subsequent lookups skip geocoding and use cached coordinates for faster, more stable results. To update the location (e.g., after relocating or for travel weeks), run `resilio profile set --weather-location "New City, Country"`.

---

## resilio profile add-sport

Add a non-running sport commitment.

**Required:**
- `--sport` - Sport name
- `--frequency` - Sessions/week (`1-7`)

**Optional:**
- `--unavailable-days` - Days you cannot do this sport (comma-separated)
- `--duration` - Typical session duration in minutes (default: `60`)
- `--intensity` - `easy|moderate|hard|moderate_to_hard` (default: `moderate`)
- `--notes` - Optional notes

**Examples:**

```bash
# Frequency with unavailable days
resilio profile add-sport --sport climbing --frequency 3 --unavailable-days tuesday,thursday --duration 120 --intensity moderate_to_hard

# Frequency only (fully flexible)
resilio profile add-sport --sport yoga --frequency 2 --duration 60 --intensity easy
```

---

## resilio profile remove-sport

Remove a sport commitment.

```bash
resilio profile remove-sport --sport climbing
```

---

## resilio profile pause-sport

Temporarily pause a sport commitment (keeps it in profile history).

**Required:**
- `--sport` - Sport name
- `--reason` - `focus_running|injury|illness|off_season|other`

**Optional:**
- `--paused-at` - Date `YYYY-MM-DD` (default: today)

**Examples:**

```bash
resilio profile pause-sport --sport climbing --reason focus_running
resilio profile pause-sport --sport cycling --reason injury --paused-at 2026-02-09
```

---

## resilio profile resume-sport

Resume a paused sport commitment.

```bash
resilio profile resume-sport --sport climbing
```

---

## resilio profile list-sports

List all sport commitments with scheduling and pause state.

```bash
resilio profile list-sports
```

Returns each sport with fields such as:
- `sport`
- `unavailable_days`
- `frequency_per_week`
- `duration_minutes`
- `intensity`
- `active`
- `pause_reason`
- `paused_at`
- `notes`

---

## resilio profile edit

Open profile YAML in `$EDITOR`.

```bash
resilio profile edit
EDITOR=vim resilio profile edit
```

---

## resilio profile analyze

Analyze synced activities and suggest profile setup values.

```bash
resilio profile analyze
```

Typical outputs include:
- `max_hr_observed`
- `weekly_run_km_recent_4wk`
- `suggested_running_priority`
- `sport_distribution`

---

**Navigation**: [Back to Index](index.md) | [Previous: Planning Commands](cli_planning.md) | [Next: VDOT Commands](cli_vdot.md)
