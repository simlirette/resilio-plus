# Phase 3: Fitness

Branch `feat/fitness-score`. Needs phase 2: the score uses the age and body weight from Profile.
Adds one migration and one coach command.

## Data

Migration, same style as `20261208000000_wellness.sql`:

- `fitness_inputs`: `athlete_id, day, vdot, confidence, source, race_distance, race_time_s, max_hr, max_hr_day, updated_at`,
  primary key `(athlete_id, day)`. The app can only read its own rows; the service role writes.

Age comes from `athlete_profile` and body weight from `body_weights`, both made in phase 2.

`source` is `coach_estimate` for now. `garmin` comes in phase 4.

## Coach command

`resilio app fitness`: computes and upserts today's `fitness_inputs` row. It also runs at the end of the weekly automation and
of `resilio app push`. A failure there is reported and never blocks the push.

- `vdot`, `confidence`: `estimate_current_vdot()`. On `VDOTError`, write nothing and say why.
- `race_distance`: the goal's distance (5k, 10k, half marathon, marathon), otherwise 10k. `race_time_s`: the VDOT table at that distance.
- `max_hr`: the **second-highest** session maximum of the last 12 months between 120 and 220 bpm, with its date. Using the second
  one ignores a single wrist-sensor spike. Fewer than 3 sessions with heart rate → null.

## Endurance (65%)

Uses the median `vdot` of the last 3 rows, treated as VO2max, turned into a percentile for men of the same age group.
Source: FRIEND registry, treadmill, Kaminsky et al. 2015 (https://pmc.ncbi.nlm.nih.gov/articles/PMC4919021).

| Age | 5 | 10 | 25 | 50 | 75 | 90 | 95 |
|---|---|---|---|---|---|---|---|
| 20–29 | 29.0 | 32.1 | 40.1 | 48.0 | 55.2 | 61.8 | 66.3 |
| 30–39 | 27.2 | 30.2 | 35.9 | 42.4 | 49.2 | 56.5 | 59.8 |

Linear between columns, clamped to 5–95. Newest row older than 60 days → no endurance score.

## Strength (35%)

For each area, the best score among its lifts in the last 8 weeks. Strength = the average of Leg, Press and Pull.

- One-rep max estimate: `weight × (1 + reps / 30)`, working sets of 1 to 12 reps, as in `e1rm()` in `resilio/core/lifting/analysis.py`.
- Compare with the table at the athlete's body weight (newest `body_weights` row), linear between body weights and between levels,
  clamped to 5–95. Levels are the 5th, 20th, 50th, 80th and 95th percentile **of people who log lifts on Strength Level**,
  a stronger group than the general population.
- Nothing in the last 8 weeks: use the area's last score and mark it `old`. Never done: `—`, and there is no Strength score.
- Only the lifts below count. Find their exercise bank ids, put them in one constant, and **show Simon the list before using it**.
  Do not guess a scale for any other exercise: dumbbell and machine variants need their own.

One-rep max in kg, by body weight (source: strengthlevel.com, read 2026-12-24):

| Lift | Area | 60 kg | 70 kg | 80 kg | 90 kg | 100 kg |
|---|---|---|---|---|---|---|
| Back squat | Leg | 49/71/98/129/162 | 62/86/116/149/185 | 75/101/132/168/206 | 87/115/148/186/226 | 98/128/163/203/244 |
| Deadlift | Leg | 61/86/117/153/191 | 75/103/137/175/216 | 89/119/155/196/239 | 102/134/172/215/260 | 114/148/188/232/279 |
| Romanian deadlift | Leg | 43/65/93/127/163 | 54/79/110/145/184 | 65/92/125/163/203 | 75/104/139/179/221 | 85/115/152/194/238 |
| Sled leg press | Leg | 71/115/173/242/319 | 90/139/202/277/359 | 109/162/230/309/395 | 127/184/255/338/429 | 144/205/280/366/460 |
| Bench press | Press | 37/53/72/95/119 | 47/64/85/110/136 | 56/75/98/124/151 | 65/85/109/137/165 | 73/95/120/149/179 |
| Shoulder press (barbell) | Press | 21/32/45/62/79 | 27/39/54/72/90 | 33/46/62/81/101 | 38/53/70/90/111 | 44/59/77/98/120 |
| Bent-over row (barbell) | Pull | 31/46/65/87/111 | 40/56/77/101/127 | 48/66/88/114/141 | 56/75/99/125/154 | 63/84/108/136/166 |
| Lat pulldown | Pull | 35/50/69/90/113 | 42/57/77/99/123 | 47/64/85/108/133 | 52/70/92/116/142 | 57/76/98/123/150 |

## Fitness score and window (`screens/04-fitness.png`)

- Fitness = 0.65 × Endurance + 0.35 × Strength. Either part missing → no score, and the window says what is missing:
  `Add your age in Profile.` · `Add your body weight in Profile.` · `Log a leg, a press and a pull lift.` · `Your coach hasn't sent a running estimate yet.`
- `+2 in 4 weeks` compares with the score 28 days earlier; hidden when there is none.
- Trend: 12 weeks, one point per week. It starts with the first `fitness_inputs` row: do not invent earlier points. Fewer than 3 points →
  `Your trend shows after 3 weeks.`
- The sentence names the lower part: `Your endurance has the most room to grow.` Within 5 points: `Endurance and strength are balanced.`
- "Where you are now": race time, VO2max and max heart rate, each with its date or meaning. Show the last value with its date, never a
  blank because today has none. While `source` is `coach_estimate`, the VO2max line reads `Estimated from your runs · 20 Dec`.

## Tests

| Case | Expected |
|---|---|
| Age 20–29, VO2max 48 | endurance 50 |
| Age 20–29, VO2max 46 | endurance 43.7 (before rounding) |
| Body weight 75 kg, bench one-rep max 91.5 kg | press score 50 |
| Endurance 62, Strength 70 | Fitness **65** |

Also cover each empty state of the window, a lift older than 8 weeks, and an age outside 20–39 (no endurance score, with the
text `No comparison for your age yet.`). Playwright: open and close Fitness from Today.
pytest: `resilio app fitness` (success, no estimate, second-highest heart rate, app unreachable).

## Done when

- Fitness matches `screens/04-fitness.png`, and Today shows the third circle.
- The app's suites and the coach's test suite pass, and `CLAUDE.md` describes `resilio app fitness`.
