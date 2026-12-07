# Polar wellness sync — design (slice 1 of the Hybrid Athlete OS idea)

**Date:** 2026-12-07
**Status:** approved in session (sections 1 and 2), failure-mode check done
**Origin:** `ideas/chatgpt/athlete_tracking_platform_conversation.md`, analysed against the repo.

## Context

- resilio already reads wellness from Intervals.icu (`resilio/core/intervals.py`, `resilio wellness sync`)
  into `data/wellness/YYYY-MM.yaml`. Only the dashboard reads it (`resilio/dashboard/loaders.py`
  `load_wellness_series`); readiness (`resilio/core/metrics.py` `compute_readiness`), the coach and the
  weekly automation do not.
- Intervals.icu merges all providers into one row per day: no per-field provenance, and implausible values
  pass through (restingHR 123 on 2026-10-05, 82-84 on other days).
- Devices from 2026-12-07: Polar Loop worn 24/7 (sleep, HRV, Nightly Recharge, steps); Garmin
  Forerunner 55 worn by day (not at night) and for training. Nov 2025 - Jun 2026 sleep/HRV history is
  Polar Loop data, held by Intervals.icu.
- Decisions already taken: extend resilio (no FitnessTrackr), personal use only, no Garmin wellness
  ingestion route of its own, runs keep arriving via Strava only.

## Goal

Polar's own wellness values, with provenance, as the primary source; Intervals.icu kept for history and
Garmin-only fields; one resolved per-day view with per-field source priority, plausibility checks and
missing kept as missing.

## Scope

1. **Polar AccessLink client** — `resilio/core/polar.py`; CLI `resilio polar auth url|exchange|status`.
   `exchange` also registers the Polar user (required by AccessLink). Credentials (client id/secret,
   access token, Polar user id) in `config/secrets.local.yaml` under `polar:` (gitignored; only resilio
   uses them, so no Supabase row).
2. **Probe first** — after auth, fetch one week, keep raw responses locally (`data/wellness/probe/`, gitignored:
   the repo is public) and record what the Loop actually returns. Test fixtures are synthetic, with the
   probe's key names. The field list below is confirmed or trimmed by the probe; nothing is
   implemented for a field the probe does not show.
3. **Raw store per source** — `data/wellness/sources/polar/YYYY-MM.yaml` and
   `data/wellness/sources/intervals/YYYY-MM.yaml`. Never overwritten by the resolver.
4. **Resolved view** — `data/wellness/YYYY-MM.yaml`, same field names the dashboard reads today.
5. **Sync** — `resilio wellness sync` runs both sources, then rebuilds the resolved view; reports per
   source. Added to the weekly automation precheck as a warning (never a stop condition).

### Non-goals (this slice)

- Personal baselines, confidence tiers, new readiness (slice 2).
- Polar exercises / auto-detected training (would duplicate Strava runs and app sessions).
- Continuous HR sample storage, webhooks, multi-user, Garmin direct API.
- Wear-time / completeness of daily steps (partial-wear days look like full days; slice 2 confidence).
- Coach-facing CLI for wellness beyond what the resolved files give (slice 2 decides how the coach reads it).

## Data model

### Polar raw (per day, grouped by AccessLink resource)

```yaml
source: polar
days:
  '2026-12-07':
    nightly_recharge: {id: <polar id or date>, fetched_at: <utc iso>, values: {hrv: 63.0, avgSleepingHR: 58, breathingRate: 14.2, ansCharge: 3.1, rechargeStatus: 4}}
    sleep:            {id: ..., fetched_at: ..., values: {sleepSecs: 25470, sleepScore: 79, deepSecs: ..., remSecs: ..., lightSecs: ..., interruptionSecs: ...}}
    activity:         {id: ..., fetched_at: ..., values: {steps: 3201, activeKcal: ...}}
```

Intervals raw keeps today's row shape (`KEPT_FIELDS`) under `source: intervals`.

### Field catalogue (code constant)

Per field: unit, provider definition, origin. `measured` = sensor value (hrv, avgSleepingHR,
breathingRate, sleep/stage durations, steps); `provider_derived` = vendor score (sleepScore, ansCharge,
rechargeStatus, activeKcal, vo2max). Vendor scores are never presented as measurements.

### Resolved view

```yaml
days:
  '2026-12-07':
    hrv: 63.0
    avgSleepingHR: 58
    restingHR: 62
    sleepSecs: 25470
    steps: 3201
    _src: {hrv: polar, avgSleepingHR: polar, restingHR: intervals, sleepSecs: polar, steps: polar}
    _rejected: {}            # {field: {value, source, reason}}
```

- **Source priority** in `config/settings.yaml` → `wellness.source_priority` (field → ordered list):
  hrv, avgSleepingHR, sleepSecs, sleepScore, deepSecs, remSecs, lightSecs, interruptionSecs,
  breathingRate, ansCharge, rechargeStatus, steps, activeKcal: `[polar, intervals]`;
  vo2max: `[intervals]`; restingHR: `[intervals]` (see below).
- **Resting HR:** Polar's Nightly Recharge HR is an average heart rate during sleep, not a resting HR.
  It fills `avgSleepingHR`. `restingHR` stays Garmin's (via Intervals.icu). If the probe shows a true
  Polar resting HR, it is added with priority `[polar, intervals]`.
- **Plausibility bounds** (outside → not used, written to `_rejected`): restingHR 30-100,
  avgSleepingHR 30-110, hrv 5-250 ms, sleepSecs 3600-57600, breathingRate 6-30, sleepScore 0-100,
  steps > 0 (0 = not worn), vo2max 20-90.
- **Missing = missing:** no key, never 0. A day with no value for any field has no entry.
- `_src` lets slice 2 build baselines from one device only.
- Resolver is a pure function `resolve(raw_by_source, priority, bounds) -> days`; no I/O.

### Day attribution (critical, from failure-mode check)

A night is keyed by its **local wake-up date** — the convention Intervals.icu uses for the same Polar
nights. If Polar keys a night differently, the polar and intervals values for one night land on two days,
shifting every series by one day and mixing nights in fallback. The probe must confirm: for the probe
week, the Polar-direct `hrv` / `sleepSecs` of each day equal the Intervals.icu values of the same day.
If they do not, the client re-keys Polar records to the wake-up date before storing.

## Sync behaviour

- Polar: each run fetches the last 28 days (the shortest window reported for sleep / Nightly Recharge;
  the probe checks the real window) and upserts by date. Re-running changes nothing; nothing is deleted.
- Transactional resources (daily activity, if steps are only available that way): write to the raw
  store first, commit the transaction after. A crash in between re-reads the same data next time; the
  upsert makes that harmless.
- Intervals: unchanged fetch (14 days, 365 on first run / `--full`); writes to its raw dir.
- `sync_state.yaml`: per source `last_success_at`, `last_attempt_at`, `last_error` (type + message).
- Result: success if at least one source succeeded; the envelope lists each source. The resolved view is
  rebuilt from whatever raw data exists.
- **Stale Polar warning:** if Polar's last success is older than 21 days, sync output and the automation
  report warn (data older than the API window is otherwise lost). Polar stays linked in Intervals.icu as a
  lower-priority backup for the same nights.

## Error handling

`PolarError(error_type, message)` modelled on `IntervalsError`: types `config`, `auth`, `rate_limit`,
`network`, `schema`. Messages never contain tokens or secrets. 401/403 → `auth` with "run
`resilio polar auth url`". 429 → `rate_limit`. Unexpected JSON → `schema`, nothing written for that
resource. Token lifetime is checked in the probe; if tokens expire, `auth status` shows the expiry.

## Migration

One-time: move existing `data/wellness/YYYY-MM.yaml` (Intervals data) to
`data/wellness/sources/intervals/`, then rebuild the resolved view. `data/wellness/` is gitignored, so
this is a local move done by a command (`resilio wellness rebuild --migrate`), idempotent: it skips
month files already shaped as resolved views (they carry `_src`). The dashboard keeps working on the
rebuilt files (same glob `[0-9]*.yaml`, same field names).

## Automation

`weekly_gate.py precheck` runs `resilio wellness sync`; a failure or stale-Polar warning goes into
`context.json` and the run report, never into stop conditions (no planning decision reads wellness yet).

## Testing

- Fixtures: synthetic Polar responses using the key names the probe recorded (public repo: no real data).
- Resolver unit tests: priority order, fallback when the first source is missing, bounds → `_rejected`,
  missing stays absent, `_src` correct, day with nothing → no entry.
- Polar client tests with mocked HTTP: each error type, no secrets in messages, transaction commit only
  after write, upsert idempotence (two syncs → same files).
- Sync tests in a tmp dir with a `.git` marker (never the repo root): one source fails → other written,
  view rebuilt, success; both fail → error.
- Migration test: old-shape files move, second run is a no-op, dashboard `load_wellness_series` reads
  the result.
- Day-attribution check is a probe acceptance step, then a fixture-based regression test.

## Risks and open points

- AccessLink coverage for the Loop (stages, breathing rate, daily activity) is unverified until the probe.
- History window 28 vs 90 days unresolved; design assumes 28.
- `data/wellness/` sits in a Resilio-Sync-watched folder; verify migrated files survive a sync cycle.

## Probe findings (2026-12-07, live, 1 night)

- Auth: client registered at admin.polaraccesslink.com, redirect `http://localhost`; token `expires_in`
  ~10 years (expires 2036-12-04), no refresh flow needed.
- `/users/sleep` → `{"nights": [...]}`, `/users/nightly-recharge` → `{"recharges": [...]}`: field names as
  documented (light/deep/rem_sleep, sleep_score, total_interruption_duration, heart_rate_variability_avg,
  heart_rate_avg, breathing_rate_avg).
- **Day attribution confirmed:** Polar `date` = `sleep_end_time[:10]` = Intervals.icu day; total sleep
  (light+deep+REM), HRV, sleeping HR and sleep score equal Intervals.icu's values → `DATE_SHIFT_DAYS = 0`.
- `ans_charge` / `nightly_recharge_status` absent on night 1 (likely need a baseline); re-check after
  3+ nights. Missing stays missing.
- `/users/activities` exists, non-transactional, returns a **bare list** keyed by `start_time` (local,
  no `date`), with `steps`, `active_calories` → Task 6 done with that shape.
- No resting-HR field from Polar → `restingHR` stays Intervals.icu (Garmin).
- Known limitation: the first wear day is partial (Loop on from 18:05 on 2026-12-06: 3,224 Polar steps vs
  Garmin's full-day count), and Polar wins by priority. Completeness/wear-time is slice 2.
- History window still to confirm (only nights since registration so far).
