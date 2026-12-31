# HYROX in the weekly plan (only when the goal is hyrox or the week has HYROX sessions)

The week stays one JSON: `workouts` (runs, designed exactly as in `SKILL.md`), `strength_sessions`
(as in `lifting_weekly.md`) and `hyrox_sessions` (this file). Run segments inside HYROX sessions do
not count in `target_volume_km`. Methodology: `docs/coaching/hyrox_methodology.md`.

## Session shape

```json
{
  "date": "2030-01-08", "day_of_week": 1, "kind": "brick", "title": "Sled brick",
  "time_of_day": "07:00", "duration_minutes": 50, "target_rpe": 6,
  "rounds": 3, "rest_between_rounds_seconds": 120,
  "warmup": [
    {"title": "Air bike + mobility", "duration_seconds": 600, "intensity": "easy",
     "notes": "Hips, ankles, thoracic; 2 x 10 m sled at 50 % to finish"}
  ],
  "segments": [
    {"segment_type": "run", "distance_m": 1000, "pace_source": "goal_bracket"},
    {"segment_type": "station", "station": "sled_push", "distance_m": 50, "load_pct_of_race": 100}
  ],
  "cooldown": [
    {"title": "Air bike, nose breathing", "duration_seconds": 600, "intensity": "Z2"},
    {"title": "Stretching", "duration_seconds": 300, "notes": "Quads, calves, hip flexors"}
  ],
  "notes": "Push low, keep moving; settle the first 200 m of each run, then hold pace."
}
```

`roxzone` (optional, true / false): the watch times the walk between exercises as its own step. Leave it out for
`full_sim` / `half_sim` (on by itself); set `true` on a test session. Normal sessions stay off: their watch station
times include walking and never count.

**Warm-up and cool-down are items, not notes.** Every HYROX session has `warmup` (before the
rounds) and `cooldown` (after) lists, shown as the WARM-UP and COOL-DOWN sections of the app's
HYROX workout screen. Item fields: `title` (required), `duration_seconds`, `distance_m`, `reps`,
`intensity` (short cue: `easy`, `Z2`, `RPE 3`), `notes`. No stations, loads or paces in them;
they are not counted in station sets or `target_volume_km`.

Kinds: `technique`, `erg_threshold`, `sled_intervals`, `station_capacity`, `brick`, `half_sim`, `full_sim`.
Stations: `ski_erg`, `sled_push`, `sled_pull`, `burpee_broad_jump`, `row_erg`, `farmers_carry`,
`sandbag_lunges`, `wall_balls`. Run `pace_source`: `vdot_easy`, `vdot_threshold`, `vdot_interval`,
`goal_bracket`. Never type `load_kg`, `pace_s_per_km` or `split_s_per_500m` by hand.

More examples:

```json
{"date": "2030-01-10", "day_of_week": 3, "kind": "technique", "time_of_day": "18:00", "duration_minutes": 35,
 "target_rpe": 4, "segments": [{"segment_type": "station", "station": "wall_balls", "reps": 20, "load_pct_of_race": 100},
 {"segment_type": "station", "station": "sled_pull", "distance_m": 25, "load_pct_of_race": 80}]}
{"date": "2030-03-07", "day_of_week": 3, "kind": "half_sim", "time_of_day": "08:00", "duration_minutes": 45,
 "target_rpe": 8, "segments": [{"segment_type": "run", "distance_m": 1000, "pace_source": "goal_bracket"},
 {"segment_type": "station", "station": "ski_erg", "distance_m": 1000, "damper": 6},
 {"segment_type": "run", "distance_m": 1000, "pace_source": "goal_bracket"},
 {"segment_type": "station", "station": "sled_push", "distance_m": 50}]}
```

## Steps

1. Read the HYROX block for the week (`resilio hyrox blocks get`): kinds allowed, sessions per week.
2. Place the sessions with the rules below, then fill targets:
   ```bash
   resilio hyrox fill-targets --file /tmp/weekly_plan_wN.json     # race loads, paces, erg splits
   resilio hyrox estimate-load --file /tmp/weekly_plan_wN.json    # one load total: runs + strength + HYROX
   ```
3. Set `target_systemic_load_au` to at least the week total from step 2.
4. `resilio plan validate-week --file /tmp/weekly_plan_wN.json` (runs the run, lifting and HYROX checks
   in one report). Fix every error; address or explain every warning.
5. Present the week with all three lists (add `hyrox_sessions` to the jq table) and ask for approval.

## Placement rules (what the validator checks)

| Rule | Level |
|---|---|
| ≤ 3 HYROX sessions per week (H7) | error |
| Heavy lunges (≥ race load) or ≥ 75 wall balls: no key run within the next 48 h (H10) | error |
| Same day as a run or a gym session: < 3 h apart = error; 3–6 h = warning; quality session first (H8). Not for up to 15 min of station practice right after a run, or an erg right after the gym: that is one session (set `time_of_day`) | error/warning |
| Full simulation < 14 days before the race, or a 2nd in the block (H17) | error |
| `target_systemic_load_au` 0 with HYROX sessions | error |
| Sled-only session the day before a key run: allowed at moderate volume (H11) | warning |
| Burpee broad jumps with a ≥ 30 min aerobic segment (H9) | warning |
| More than 2 hard sessions (quality runs + HYROX at RPE ≥ 7) | warning |
| Long run > ~90 min (H6); running outside ~50 % of total time (H5) | warning |
| Taper week not 40–60 % below the last build week (H18) | warning |
| ACWR > 1.3: cut HYROX sessions first (H25); knee/tendon flag: cut lunges and BBJ first (H19) | warning |
| Race ≤ 21 days away and no 100 m lunge test at race load with zero drops (H15) | warning |
| Erg damper ≠ 6 in race-specific sessions (H14); unfilled loads or paces; kinds outside the block | warning |

Station sets (sleds, lunges, wall balls, carries) are added to the lifting volume, so the MRV warning
covers gym + HYROX together. Sled sessions are not leg days for the lifting placement rule.

## Session design notes

- Prioritise sled push → run and lunges → run transitions (H12); the row is the recovery station.
- Wall balls: planned break sets, never to failure; practise after lunges (H16).
- Ergs at damper ~6 in race-specific work (H14).
- If the athlete says equipment is unavailable for one session (travel, closed gym), adapt that
  session in chat as a one-off and write what changed in its `notes`. No plan rule changes.

## App Profile place (`training_place`)

`training_place: gym` (Normal gym in the app) = runs and lifting only: no HYROX stations and never a substitute. With a
HYROX goal and `gym`, stop and ask the athlete (main agent) instead of planning stations.
