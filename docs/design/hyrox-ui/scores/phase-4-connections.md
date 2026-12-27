# Phase 4: Connections

Branch `feat/connections`. Do not start before Simon says he is at his computer with access to his accounts.
Three independent parts. Build and merge them in this order.

## Part A: does Garmin really return VO2max?

Sources disagree, so test before building anything.

1. Simon creates a key in Garmin Connect on the web (Settings → Personal API, one year) and puts it in the coach's local secrets file himself. He never
   pastes it in a chat.
2. Read Garmin's own Personal API documentation for the calls. **Do not guess an address.** Third-party tools name the host
   `personal.connectapi.garmin.com` and swap the key for a short-lived token first.
3. New command `resilio garmin probe`: prints the VO2max values of the last 90 days, with dates. Read only. Never prints the key.

**Then stop and show Simon the result.**

- At least one value → part B.
- Nothing → no Garmin row in Profile. Fitness keeps the coach's estimate for good. Go to part C.

## Part B: Garmin in the app (`screens/10-garmin.png`)

- Migration: `provider_keys` (`athlete_id, provider, secret, created_at, last_ok_at, last_error_kind`), service role only, with the same protection as
  `polar_tokens`. Column `vo2max` (null) added to `fitness_inputs`.
- `connections` gains `garmin_connect` and `garmin_disconnect`. Connect tests the key first and stores it only when the test passes.
- The key goes from the text box to the function over HTTPS. The app never stores it, logs it or shows it again. Empty the box after sending.
- VO2max is fetched with the existing morning schedule and written to `fitness_inputs`.
- Messages: `This key doesn't work. Create a new one and try again.` · `Garmin didn't answer. Try again later.`
- When Garmin refuses a key that used to work: the row reads `Problem` and the window says `Your Garmin key has expired. Create a new one.`

**One source, one switch.** Once connected, Fitness uses Garmin's VO2max and keeps it. If Garmin stops, keep its last value with its date. Do not go back to
the coach's estimate by yourself: the score would move without any change in fitness. Because the source changed, the trend and `+2 in 4 weeks`
start again on the day of the switch. The race time still comes from the coach's estimate.

## Part C: sign in to Polar and Strava from the app

Today both sign-ins are done on the PC (`resilio polar auth`, `resilio auth`). Keep those commands working.

1. The app asks `connections` for a sign-in address. The function creates a random `state`, stores its hash with the athlete, the provider and a 10-minute
   limit, and returns the address.
2. The phone opens it. After approval the provider calls the **function**, not the app: Safari does not share the installed app's login, so `state` is what
   identifies the athlete. It works once.
3. The function swaps the code, stores the token where it lives today (`polar_tokens`, `strava_tokens`) and redirects to a page of the app that says
   `Polar is connected. You can go back to the app.`

- Port `exchange_code` from `resilio/core/polar.py`, including the user registration (409 = already registered, which is fine).
- Strava keeps the scopes in `resilio/core/strava.py`. If he unticks one, say `Strava needs access to your activities.` and store nothing.
- Save a new Strava token through the existing lock (`strava_token_claim` / `strava_token_save`).
- `SIGN IN AGAIN` runs the same flow. `Disconnect` asks once, then deletes the token. Saved nights and runs stay.

**Simon does by hand** (give him exact steps when you get there):

- add the function's address as a redirect address in his Polar and Strava developer settings, keeping `http://localhost` working for the PC commands;
- add the Polar client id and secret to the function's secrets. The Strava ones are already there.

## Last step: take Intervals.icu out of wellness

Only after part C, and after 7 nights in a row where Polar alone gave the sleep score, HRV and sleeping heart rate.

- The `wellness` function stops calling Intervals.icu. Its saved rows stay, and so do the tables.
- Keep its two function secrets: they will send planned runs to the watch later.
- Update the wording in `CLAUDE.md` and `docs/coaching/cli/cli_wellness.md`.

## Tests

- `state`: expired, used twice, wrong provider, unknown.
- No answer, log line or error ever contains a key, a token or a code.
- Garmin: good key, bad key, no VO2max, expired key, source switch.
- Disconnect keeps the history and Today shows `No data last night` the next day.
- The PC sign-in commands still work.

## Done when

- Simon connects and disconnects Polar, Strava and, if part A passed, Garmin from his phone.
- All suites pass and `CLAUDE.md` describes where each key and token lives.
