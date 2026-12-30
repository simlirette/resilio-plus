# Wellness and Polar commands

Wellness comes from two sources: **Polar AccessLink** (Polar Loop: sleep, stages, HRV, sleeping HR,
breathing rate, ANS charge, Recharge status, steps when available) and **Intervals.icu** (Polar history
before AccessLink, Garmin resting HR and VO2max).

The `wellness` Edge Function (Supabase) does the fetching and the resolving. It runs on a schedule
(05, 07 and 09 UTC) and when the app opens (throttled to once per 15 minutes) and writes
`wellness_raw` (per source), `wellness_days` (one resolved value per field per day, `_src` = which
source, `_rejected` = implausible values left out) and `wellness_sync_state`. The app only reads them.
`resilio wellness sync` copies the cloud result into `data/wellness/` (`sources/<source>/` raw files and
the combined `YYYY-MM.yaml` view). Missing means missing, never 0.

| Command | What it does |
|---|---|
| `resilio wellness sync` | Copy the cloud wellness (raw rows + resolved days) to `data/wellness/`; no provider is called from this PC |
| `resilio wellness push-history` | One-time: upload the local `data/wellness/sources/` history to the cloud and have the function rebuild every day (output: `raw_rows`, `skipped`) |
| (app) Profile → Polar → CONNECT / SIGN IN AGAIN | The usual way: signs in on the phone; the `oauth` function stores the token in `polar_tokens` |
| `resilio polar auth url` | Authorization URL (client id/secret in `config/secrets.local.yaml` -> `polar`) |
| `resilio polar auth exchange --code CODE` | Token + Polar user registration; the token is stored in Supabase `polar_tokens` |
| `resilio polar auth status` | Connected or not, token expiry if any (never prints the token) |
| `resilio polar auth move-token` | Move a legacy local token file into Supabase `polar_tokens` |

**Where the rules live**: source priority per field and plausibility bounds are in
`apps/hyrox/supabase/functions/_shared/wellness.ts` (Polar first; `restingHR` and `vo2max` from
Intervals.icu = Garmin). There is no local override. Bounds cover sleep, HRV and heart-rate fields,
`ansCharge` (-10..10) and `rechargeStatus` (1-6); rejected values are listed under `_rejected`.
`avgSleepingHR` (Polar) is not a resting HR. Polar exercises are never imported (runs come from Strava,
sessions from the app).

**Secrets**: the Intervals.icu key is a function secret, so local `INTERVALS_ICU_*` environment
variables are no longer needed. Polar client id/secret stay in `config/secrets.local.yaml`.

**Safeguards**
- A warning appears when the cloud sync is older than 36 h (broken schedule); a stale Polar (AccessLink
  keeps ~28 days) also warns. Both are notes, never a stop for the weekly automation.
- The mirror refuses rather than losing local days: if the cloud result lacks (day, group) pairs or
  resolved days that exist locally, `wellness sync` fails and leaves `data/wellness/` unchanged.
- Only privileged callers bypass the 15-minute throttle; `force` from a normal client does not.

**Parity check**: `python scripts/wellness_parity.py` compares the cloud `wellness_days` with the local
combined view and lists differences (0 differences expected).
