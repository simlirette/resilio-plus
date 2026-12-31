# HYROX macro plan (only when the goal type is hyrox)

HYROX configures the existing macro workflow; it does not replace it. Every step in `SKILL.md` runs
as written. This file adds what changes for a hyrox goal. Methodology: `docs/coaching/hyrox_methodology.md`.

## Running side (existing logic, HYROX targets on top)

- `resilio plan create-macro --goal-type hyrox …` uses the 10K-like volume model (HYROX running is
  8 km below threshold; a half-marathon plan would push long runs to ~2 h). Phase split: base 25 %,
  build 37.5 %, peak 25 %, taper 12.5 % (REF §9.1 16-week template), taper never above 2 weeks (H18): on a
  long plan the extra weeks go to the base.
- Keep the 10 %/week progression and recovery weeks exactly as for any plan.
- **Long run ≤ ~90 min** (H6): add aerobic volume through run frequency or ergs, not a longer long run.
- **Running ≈ 50 % of weekly training time** (H5), counting runs, strength and HYROX sessions.
- Race-pace work uses the goal bracket pace (`resilio hyrox pace --division D --time H:MM:SS`).
- Compressed versions: 12 weeks = foundation 3 → build 5 → specific 2–3 → taper 1–2; 8 weeks only with
  an existing base; < 6 weeks = technique, pacing rehearsal and freshness only.

## HYROX blocks

Write one block per phase and save them after the macro exists:

```json
[
  {"start_week": 1, "end_week": 4, "focus": "foundation", "hyrox_sessions_per_week": 1, "allowed_kinds": ["technique", "erg_threshold"]},
  {"start_week": 5, "end_week": 10, "focus": "specific_build", "hyrox_sessions_per_week": 2, "allowed_kinds": ["brick", "station_capacity", "sled_intervals", "erg_threshold"]},
  {"start_week": 11, "end_week": 14, "focus": "race_specificity", "hyrox_sessions_per_week": 2, "allowed_kinds": ["half_sim", "brick", "station_capacity"], "full_sim_week": 12},
  {"start_week": 15, "end_week": 16, "focus": "taper", "hyrox_sessions_per_week": 1, "allowed_kinds": ["technique", "brick"]}
]
```

```bash
resilio hyrox blocks set --file /tmp/hyrox_blocks.json
resilio hyrox blocks get
```

The command refuses blocks that break a hard rule and warns on the rest:
- at most 3 HYROX sessions per week (H7); 2–3 station-focused in the build;
- race > 12 weeks away and a weak base → foundation work is technique only (H1);
- at most one full simulation per block, finishing ≥ 14 days before the race (H17); half sims are the specific tool;
- the last block is a 1–2 week taper (H18: volume −40–60 %, frequency kept, strength reduced not removed);
- block focus should match the running phase (foundation ↔ base, specific_build ↔ build,
  race_specificity ↔ peak, taper ↔ taper). Align deloads with the running recovery weeks.

## Load targets

`target_systemic_load_au` must include HYROX work (never 0 for a HYROX athlete). Per week, add the
planned HYROX sessions to the running and lifting load:

```bash
resilio hyrox estimate-load --kind brick --minutes 50 --rpe 6      # one session, systemic + lower body
```

Multipliers are provisional (REF §11); say so if the athlete asks about load numbers.

## Lifting blocks and lifting goal (D3)

Lifting blocks stay as in `lifting_macro.md`. Propose the existing lifting goal that fits each phase;
**the athlete's chosen goal always wins**:

| HYROX phase | Runner / triathlete | Strength / CrossFit | Generalist / beginner |
|---|---|---|---|
| Foundation | `strength` or `hypertrophy_athletic` (2× whole body) | `maintenance` (H24: ~⅓ volume during the run build) | `hypertrophy_athletic` |
| Specific build | `hypertrophy_athletic` → 1 heavy lift + maintenance | `maintenance` | `maintenance` |
| Race specificity / taper | `maintenance` (reduced, not removed) | `maintenance` | `maintenance` |

Station work (sleds, lunges, wall balls, carries) counts as hard sets in lifting volume, so lower the
gym leg sets when HYROX station volume rises. A goal change at a block boundary is a program change:
one `resilio lift push` after the athlete approves it, never weekly.

## Review document

Add a "HYROX" section to the review doc: the blocks table, the goal-check result in plain language,
and the lifting goal per phase. Present it inline like the rest of the review.

## App Profile place (`training_place`)

`training_place: gym` (Normal gym in the app) = runs and lifting only: no HYROX stations and never a substitute. With a
HYROX goal and `gym`, stop and ask the athlete (main agent) instead of planning stations.
