# Wellness and Polar commands

Wellness comes from two sources: **Polar AccessLink** (Polar Loop: sleep, stages, HRV, sleeping HR,
breathing rate, ANS charge, Recharge status, steps when available) and **Intervals.icu** (Polar history
before AccessLink, Garmin resting HR and VO2max). Raw values per source live in
`data/wellness/sources/<source>/`; `data/wellness/YYYY-MM.yaml` is the combined view (one value per field
per day, `_src` = which source, `_rejected` = implausible values left out). Missing means missing, never 0.

| Command | What it does |
|---|---|
| `resilio polar auth url` | Authorization URL (client id/secret in `config/secrets.local.yaml` → `polar`) |
| `resilio polar auth exchange --code CODE` | Token + Polar user registration (token in `config/polar_token.local.yaml`, git-ignored via `config/polar_token.local.*`) |
| `resilio polar auth status` | Connected or not, token expiry if any (never prints the token) |
| `resilio wellness sync [--full]` | Both sources, then rebuild; ok if at least one source worked |
| `resilio wellness rebuild` | Rebuild the combined view from raw files (no network) |

Source priority per field: `config/settings.yaml` → `wellness.source_priority` (defaults in
`resilio/core/wellness_resolve.py`). Polar's API keeps ~28 days: a warning appears after 21 days without
a Polar sync. `avgSleepingHR` (Polar) is not a resting HR; `restingHR` comes from Garmin via Intervals.icu.
Polar exercises are never imported (runs come from Strava, sessions from the app).

**Migration**: the first `resilio wellness sync` moves the old flat month files into
`data/wellness/sources/intervals/` automatically; nothing to run by hand.

**Plausibility bounds**: values outside the allowed range are left out of the combined view and listed
under `_rejected`. Besides sleep, HRV and heart-rate fields, the bounds cover `ansCharge` (-10..10) and
`rechargeStatus` (1-6).
