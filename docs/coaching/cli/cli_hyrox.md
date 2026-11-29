# HYROX Commands (`resilio hyrox`)

HYROX add-on for athletes with a hyrox goal or a HYROX profile. Everything else in the CLI behaves the
same for athletes without HYROX. Full race equipment is assumed. Race results are athlete-provided:
never scrape results.hyrox.com or third-party sites. Methodology: `docs/coaching/hyrox_methodology.md`.

All commands print the standard JSON envelope (`ok`, `message`, `data` / `error_type`).

## Profile and goal

```bash
resilio hyrox profile get
resilio hyrox profile set --level open|pro --sex women|men [--format singles|doubles|relay]
    [--doubles-category women|men|mixed] [--archetype runner|strength|generalist|beginner]
    [--double-days/--no-double-days] [--notes TEXT]
resilio goal set --type hyrox --date YYYY-MM-DD [--time H:MM:SS] [--division men_open]
resilio goal validate            # for hyrox: data.hyrox_goal_check
resilio hyrox goal-check [--time H:MM:SS] [--division D]
```

`goal-check` → `status` (`plausible` | `needs_faster_running` | `runs_not_limiting` | `no_reference` |
`no_vdot`), `goal_pace`, `band` (pace range the threshold pace supports), `gap_s_per_km`, `vdot`,
`vdot_source`. Rule H13.

## Benchmarks

```bash
resilio hyrox benchmark add --test T --date YYYY-MM-DD (--seconds N | --time MM:SS)
    [--load-kg X] [--surface TEXT] [--damper N] [--breaks 25-25-25-25] [--drops N] [--notes TEXT]
resilio hyrox benchmark list [--test T]
```

Tests: `run_1k_fresh`, `ski_1000m`, `row_1000m`, `wall_balls_100`, `sled_push_50m`, `sled_pull_50m`,
`farmers_200m`, `lunges_100m`, `pft`. Sled tests require `--surface` (H20).

## Race lookups

```bash
resilio hyrox divisions [--division men_open]   # loads, distances, presets, penalties (Singles rulebook)
resilio hyrox pace --division D --time H:MM:SS  # average run pace of the 5-minute finish bracket (tier D)
```

## Race results and analysis

```bash
resilio hyrox result add --file result.json [--replace]   # old file archived, never deleted
resilio hyrox result list
resilio hyrox result show [--date YYYY-MM-DD]
resilio hyrox analyze [--date YYYY-MM-DD]
```

`result.json`: `date`, `venue`, `division`, `total_s`, `runs_s` (8), `stations_s` (all 8 stations),
`roxzone_s`, optional `notes`. Singles only in v1. `analyze` → `run_decay_pct`, `roxzone`,
`compromised_run`, `station_gaps` (sleds shown, not compared), `limiter` (provisional), `rule`.

## Planning

```bash
resilio hyrox blocks set --file blocks.json     # MasterPlan.hyrox_blocks; refuses hard-rule breaks
resilio hyrox blocks get
resilio hyrox fill-targets --file week.json [--overwrite]    # loads, paces, erg splits (in place)
resilio hyrox estimate-load --file week.json                 # runs + strength + HYROX load per week
resilio hyrox estimate-load --kind brick --minutes 50 --rpe 6
resilio plan validate-week --file week.json     # run + lifting + HYROX checks, one report
resilio hyrox adherence --week N                # planned HYROX sessions vs synced activities
```

`validate-week` adds `data.week_planned_load` (`runs`, `strength`, `hyrox`, `total`, each with
`systemic_au` and `lower_body_au`) and `data.hyrox` (`station_sets`, `hyrox_run_km`, `run_time_share`,
`hard_time_share`) only for HYROX weeks. `resilio lift volume` adds `hyrox_station_sets` only when
HYROX sessions were completed that week; station work also logged in Hevy counts once.
`resilio week` adds `planned_hyrox_sessions` only when the week has HYROX sessions.
