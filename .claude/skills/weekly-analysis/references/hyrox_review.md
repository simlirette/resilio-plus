# HYROX in the weekly review (only when the goal is hyrox or the week had HYROX sessions)

The review keeps every existing step (runs, lifting, multi-sport balance). Add:

```bash
resilio hyrox adherence --week N        # planned HYROX sessions vs synced activities (date ±1 day, by type)
resilio lift volume --week-start MONDAY  # includes hyrox_station_sets when HYROX sessions were done
```

- **Adherence:** `exact` / `family` / `generic` match quality, missing sessions, unplanned HYROX
  activities. A `generic` match (an unnamed HIIT or Workout activity) is fine; ask the athlete to name
  HYROX sessions "HYROX …" next time so the type is exact.
- **Leg volume:** station sets count in lifting volume. Station work also logged in Hevy on the same
  day is counted once (`deduplicated_with_hevy`). Use the combined total when you judge leg fatigue.
- **Execution:** compare actual RPE and duration with the plan. After any brick or simulation with
  run splits, look at run decay (later runs vs the first) and the runs after sled push and lunges (H12).
- **Load:** the week load includes HYROX sessions; ACWR > 1.3 → cut HYROX sessions first next week (H25).
- **Race results:** when the athlete pastes a race result, store it and analyse it
  (`resilio hyrox result add --file …`, `resilio hyrox analyze`). Never fetch results from any website.
- **Retests:** every 4–6 weeks (REF §6); sled tests only compared on the same surface (H20).
- Speak in plain language: "your runs held up well after the sled" rather than raw splits.
