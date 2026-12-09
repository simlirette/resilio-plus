# App wellness 2a — cloud data path + coach mirror — design

**Date:** 2026-12-07
**Status:** approved in session (approach, split, sections 1-2, failure-mode check)
**Builds on:** `2026-12-07-polar-wellness-sync-design.md` (slice 1, merged PR #22)
**Followed by:** 2b — app screens (Today recovery card, Progress trends), separate design.

## Goal

The HYROX iPhone app becomes the one app the athlete opens. Polar Flow, Garmin Connect and Strava stay
installed as background sync pipes. For that, wellness must live in Supabase and refresh without the PC:
a Supabase Edge Function fetches Polar AccessLink and Intervals.icu, resolves one value per field per day,
and writes it to Supabase. The PC coach copies it down instead of fetching itself.

## Decisions (athlete, 2026-12-07)

- Cloud fetch (works with the PC off), not a PC push.
- The cloud pulls both Polar and Intervals.icu (Garmin resting HR, VO2max, Polar history Nov 2025-Jun 2026).
- Refresh on app open (throttled to 15 min) + morning schedule.
- The PC coach mirrors Supabase (one fetcher, one truth); Polar token lives only in Supabase.
- "HRV vs your normal" (used by 2b): median of the last 28 nights with HRV, shown only with >= 7 nights;
  replaced later by the slice-3 baselines.
- Approach 1: one TypeScript resolver in `supabase/functions/_shared/wellness.ts`, shared by the Edge
  Function and the app (existing pattern: `_shared/watch.ts`, `functions/strava/lib.ts`). The Python
  resolver and the PC-side Polar / Intervals.icu fetch are retired after the parity check.

## Scope (2a)

1. **Migration** (`apps/hyrox/supabase/migrations/`): tables `polar_tokens`, `wellness_raw`,
   `wellness_days`, `wellness_sync_state`; RLS; pg_cron + pg_net schedule reading its secret from Vault.
2. **Shared TS** `_shared/wellness.ts`: Polar and Intervals.icu normalisers (same mappings as slice 1,
   including the activities bare list keyed by `start_time`), field catalogue, priority, bounds, resolver,
   `hrvNormal()`.
3. **Edge Function** `wellness`: handler with injected deps (testable like `strava/lib.ts`).
4. **Python**: `resilio polar auth exchange` saves the token to `polar_tokens`; one-time
   `resilio polar auth move-token` (local file → Supabase, then deletes the local file);
   `resilio wellness push-history`; `resilio wellness sync` becomes a download into `data/wellness/`;
   36 h stale warning.
5. **Rollout** with a parity check before the switch; docs (CLAUDE.md, `cli_wellness.md`).

### Non-goals (2a)

- Any app screen (2b). Baselines / confidence tiers / readiness (slice 3).
- Multi-user product work (tables carry `athlete_id`, the cron loops over token rows, nothing more).
- Garmin direct API; Polar exercises; webhooks.

## Data model (Supabase)

```sql
polar_tokens(athlete_id uuid pk -> athletes, access_token text not null, polar_user_id text not null,
             obtained_at timestamptz not null, expires_at timestamptz)          -- service role only
wellness_raw(athlete_id uuid -> athletes, source text check (source in ('polar','intervals')),
             day date, grp text check (grp in ('sleep','nightly_recharge','activity','wellness')),
             vals jsonb not null, provider_id text, device text, fetched_at timestamptz,
             primary key (athlete_id, source, day, grp))
wellness_days(athlete_id uuid -> athletes, day date, vals jsonb not null, src jsonb not null,
              rejected jsonb not null default '{}', resolved_at timestamptz not null,
              primary key (athlete_id, day))
wellness_sync_state(athlete_id uuid -> athletes, source text, last_attempt_at timestamptz,
                    last_success_at timestamptz, last_error text, primary key (athlete_id, source))
```

- `vals` uses the slice-1 field names (`hrv`, `avgSleepingHR`, `restingHR`, `sleepSecs`, `lightSecs`,
  `deepSecs`, `remSecs`, `interruptionSecs`, `sleepScore`, `breathingRate`, `ansCharge`,
  `rechargeStatus`, `steps`, `activeKcal`, `vo2max`). Missing = key absent, never 0.
- `rejected`: `{field: [{value, source, reason}]}` (slice-1 shape).
- RLS: `wellness_raw`, `wellness_days`, `wellness_sync_state` — authenticated may select rows of their own
  athlete; no client insert/update/delete. `polar_tokens` — revoke all from anon/authenticated.

## Edge Function `wellness`

- **Callers**: the app (user JWT → that athlete) and pg_cron (header `x-cron-secret` matching the Vault
  secret → every athlete with a `polar_tokens` row). Body `{force?: boolean, rebuild?: "all"}`;
  `rebuild: "all"` only for the cron secret / service role.
- **Throttle**: an app call returns the stored state without fetching if `last_attempt_at` of both sources
  is < 15 min old (cron and `force` from service role bypass it).
- **Fetch**: Polar `/v3/users/sleep`, `/v3/users/nightly-recharge`, `/v3/users/activities` (window the API
  gives, ~28 days); Intervals.icu `/athlete/{id}/wellness` last 14 days. Each source independent.
- **Write**: upsert `wellness_raw` rows; then for every touched day read all raw rows of that day (both
  sources) and upsert the resolved `wellness_days` row; upsert `wellness_sync_state`.
- **Response**: `{sources: {polar: {ok, days, error?}, intervals: {...}}, resolved_days, synced_at}` —
  never tokens or raw provider bodies.
- **Secrets**: `INTERVALS_ICU_API_KEY`, `INTERVALS_ICU_ATHLETE_ID`, `WELLNESS_CRON_SECRET` as function
  secrets; the cron SQL reads the same cron secret from Vault (`vault.decrypted_secrets`). No literal in
  the repo.
- **Schedule**: pg_cron at 05:00, 07:00, 09:00 UTC (≈ 6, 8, 10 Prague) via `net.http_post`.

## Shared TS `_shared/wellness.ts`

Pure functions, no I/O: `normalizePolarNights`, `normalizePolarRecharges`, `normalizePolarActivities`,
`normalizeIntervals`, `FIELDS`, `DEFAULT_PRIORITY` (Polar first; `restingHR`, `vo2max` Intervals only),
`BOUNDS` (slice-1 values incl. ansCharge -10..10, rechargeStatus 1-6, steps > 0, NaN rejected),
`resolveDay(rawRows) -> {vals, src, rejected} | null`, `hrvNormal(days, onDay) ->
{state: "building", nights} | {state: "ready", median, nights, delta}`.

## Python (coach)

- `resilio polar auth exchange`: token → `polar_tokens` via service role (`resilio/core/applink`
  client); no local token file. `polar auth status` reads Supabase.
- `resilio polar auth move-token`: one-time copy of `config/polar_token.local.yaml` into `polar_tokens`,
  then deletes the local file.
- `resilio wellness push-history`: uploads `data/wellness/sources/{polar,intervals}/` to `wellness_raw`
  (upsert, idempotent), then calls the function with `rebuild: "all"` (service role).
- `resilio wellness sync`: downloads `wellness_raw`, `wellness_days`, `wellness_sync_state` and writes
  `data/wellness/sources/<source>/YYYY-MM.yaml`, `data/wellness/YYYY-MM.yaml` (`view: resolved`, `_src`,
  `_rejected` — byte-compatible field names with slice 1) and `sync_state.yaml`. Warning when the last
  cloud success is older than 36 h. The weekly gate keeps treating wellness as notes only.
- Retired after the parity check: `polar_wellness.py` fetching, Intervals.icu wellness fetch in
  `intervals.py`, `wellness_resolve.py` (its test cases are ported to vitest), local resolving in
  `wellness_sync.py`.

## Errors

| Case | Behaviour |
|---|---|
| Polar 401/403 | source error "Polar token rejected: reconnect with `resilio polar auth url`"; Intervals continues |
| Polar no new night | not an error; the day has no sleep values yet |
| Rate limit / network | recorded per source; next app open or cron retries |
| App call within 15 min | no fetch; stored state returned |
| Concurrent cron + app run | idempotent upserts; resolving is deterministic |
| Cron silently broken | coach warns at > 36 h since last cloud success; app shows sync time (2b) |
| Unexpected exception | source error with a short reason (class name), never provider text or tokens |

## Testing

- vitest: normalisers on synthetic fixtures (slice-1 fixtures reused), resolver cases ported from
  `tests/unit/test_wellness_resolve.py`, `hrvNormal`, the function handler with injected fake Polar /
  Intervals / DB (pattern: `src/lib/strava.test.ts`).
- Database: RLS checks in `supabase/tests` (own rows readable, no client writes, `polar_tokens` hidden).
- pytest with a fake `SupabaseRest`: download writes the slice-1 file format and the dashboard loaders read
  it; `push-history` idempotent; token exchange / move-token never print the token; 36 h warning.
- **Parity check (rollout gate)**: after `push-history` + rebuild, every `wellness_days` row equals the
  local resolved view (`data/wellness/YYYY-MM.yaml`) field by field; any difference stops the switch.

## Rollout

1. Migration applied; function deployed; function secrets + Vault secret set; cron created.
2. `resilio polar auth move-token`; `resilio wellness push-history`; one forced function run.
3. Parity check against local files (backup `C:/Users/simon/resilio-plus-backups/wellness-2026-12-07`).
4. Switch `wellness sync` to download; remove the retired Python code; docs.
Rollback before step 4: nothing local changed. After step 4: the previous release still runs on the local
files, which the download keeps in the same format.

## Failure modes (checked)

1. Polar Flow has not synced the Loop when the app opens → no "last night" (minor; 2b shows "Last night
   not in yet — open Polar Flow"; reopening fetches again).
2. Mirror format drift breaks dashboard / readiness / gate (critical if missed) → same file format, tested
   with the dashboard loaders, parity gate before the switch.
3. Schedule breaks silently (minor) → 36 h warning + app sync time.
4. Time zones (Prague / Toronto) (minor) → provider wake-up dates kept; fixed UTC cron; app open also fetches.
5. Intervals.icu key can also write (minor) → function secret only, function only reads.
