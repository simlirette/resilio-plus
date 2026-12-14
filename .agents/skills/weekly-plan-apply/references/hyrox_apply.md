# Applying a week with HYROX sessions (only when the week JSON has `hyrox_sessions`)

Everything in `SKILL.md` applies unchanged. For a week with HYROX sessions:

- `resilio plan validate-week` already runs the HYROX checks; a HYROX error blocks the apply like any other error.
- `resilio plan populate` stores `hyrox_sessions` in the same week as runs and strength sessions.
  A later run-only update keeps them.
- After applying, run `resilio plan week --week N` and confirm `hyrox_sessions` is present alongside
  `workouts` (and `strength_sessions` when planned).
- **No Hevy push for HYROX.** HYROX sessions are logged as Strava activities (named "HYROX …" or with a
  station keyword) with session RPE. `resilio lift push` stays reserved for lifting program changes.
- When Google Calendar is on, the sync after populate includes the HYROX events (segments listed in each description).
