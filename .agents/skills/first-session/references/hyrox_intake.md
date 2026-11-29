# HYROX intake (only when the athlete chooses a HYROX goal)

Read this file only when the athlete says their goal is a HYROX race. For every other athlete the
normal onboarding steps apply unchanged. HYROX is an add-on: the running intake (VDOT, history,
constraints) and the lifting intake still run as usual; this file adds the HYROX part.

Methodology: `docs/coaching/hyrox_methodology.md`. Rules: `docs/knowledge/hyrox_coach_rules.json`.

## 1. Equipment confirmation (ask first, one question)

Ask exactly one question before anything else HYROX-related:

> "Do you have access to a gym with the full HYROX equipment?"

(Full equipment = sled + turf, SkiErg, RowErg, a wall-ball target at race height with a race-weight
ball, a sandbag, and kettlebells or dumbbells for carries.)

- **Yes** → continue with step 2.
- **No** → explain that HYROX preparation needs this equipment (the stations are trained as
  themselves; there is no substitute plan), and suggest finding a HYROX Training Club or an equipped
  gym. **Do not set a hyrox goal and do not build a HYROX plan with gaps.** Offer to continue with a
  running + lifting plan meanwhile; the athlete chooses.

Later, if the athlete says equipment is unavailable for one specific session (travel, gym closed),
adapt that one session in chat as a one-off and note it in the session's `notes`. It is not a plan rule.

## 2. Race and division (factual, batch these)

Collect in one message: race date, target finish time (or "finish"), level (Open or Pro), sex
category (Women or Men), format (Singles, Doubles, Relay), background (runner / strength or CrossFit /
generalist / beginner), and whether two sessions on one day are possible (≥ 6 h apart).

- v1 plans and analyses **Singles** only. For Doubles/Relay, store the format and say the plan uses
  Singles loads and rules.

```bash
resilio hyrox profile set --level open --sex men --format singles --archetype runner --double-days
resilio goal set --type hyrox --date YYYY-MM-DD --time H:MM:SS      # division defaults to the profile
resilio hyrox goal-check                                             # rule H13
```

Explain the goal check in plain language (no metric dump):
- `plausible` → "Your running fitness supports the run pace this goal needs."
- `needs_faster_running` → "The goal needs runs about N s/km faster than your current fitness
  supports; we either build the engine or adjust the goal." Discuss before the macro plan.
- `runs_not_limiting` → "Running is not your limiter for this goal; the stations are where time goes."
- `no_vdot` / `no_reference` → get a recent 5 km / 10 km result first, or note the time is outside the table.

## 3. Previous HYROX result (strongly recommended)

Ask the athlete to paste their splits (8 runs, 8 stations, Roxzone, total, venue, date). **Never fetch
or scrape results.hyrox.com or any third-party results site.** Write the JSON and store it:

```bash
resilio hyrox result add --file /tmp/hyrox_result.json
resilio hyrox analyze
```

Use the limiter (`stations` → rule H2, `engine` → rule H3, `balanced`) to frame the plan. Sled times
are never compared across venues (H20).

## 4. Benchmarks (optional at intake; plan them in week 1 otherwise)

```bash
resilio hyrox benchmark add --test ski_1000m --time 4:05 --date YYYY-MM-DD --damper 6
resilio hyrox benchmark add --test sled_push_50m --seconds 70 --date YYYY-MM-DD --surface "gym turf" --load-kg 152
resilio hyrox benchmark list
```

Tests: `run_1k_fresh`, `ski_1000m`, `row_1000m`, `wall_balls_100` (record `--breaks`),
`sled_push_50m` / `sled_pull_50m` (always `--surface`), `farmers_200m`, `lunges_100m` (record `--drops`), `pft`.

## 5. Injury context (contextual: ask, then wait)

Knee and tendon complaints are the most frequent HYROX injuries (REF §13). Ask about them one at a
time and wait for the answer. Record active ones with `resilio memory add --type INJURY_HISTORY`
and a `body:knee` / tendon tag; tag healed ones `resolved` so the HYROX checks ignore them.

## 6. Lifting goal

Keep the athlete's own lifting goal. `macro-plan-create/references/hyrox_macro.md` lists which
existing lifting goal fits each HYROX phase; propose it, the athlete decides.
