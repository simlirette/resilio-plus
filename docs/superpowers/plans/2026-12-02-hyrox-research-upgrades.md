# HYROX research upgrades (I1 watch backend, I2 logging wins, I3 station board)

Branch `feat/hyrox-research-upgrades` (worktree `.worktrees/hyrox-research-upgrades`), based on `feat/hyrox-run-actions` (PR #18, not merged yet: it holds the shared Strava store the new work sits next to). One PR, one STOP per phase.

## I1 Watch link backend
1. Migration `20261203000000_watch_link.sql`: `watch_tokens` (+ column-level grants so the app never reads `token_hash`), `session_logs.source` accepts `watch`, `session_logs.rid` + unique `(athlete_id, rid)`, `athletes.timezone`.
2. `supabase/functions/_shared/watch.ts`: pure logic (hash, token check, step builder, size trimming, body validation, idempotent log write) behind injected deps, like `strava/lib.ts`. `watch-plan` and `watch-log` are thin wiring. `verify_jwt = false` for both.
3. Vitest `src/lib/watch.test.ts`: bad token, revoked token, size trim, 413, idempotent resend, sid null, unknown step kind, 400 reasons.
4. App: Settings page (gear on Today) → Watch codes: create (shown once, copy), list, revoke. Watch logs read as done everywhere (id `log_<sid>`), per-step splits + "watch" tag in the logged session page.
5. Coach: `resilio app signals` + weekly_gate tests with `source=watch` logs.
6. `docs/watch-api.md`. Gate: deploy, PowerShell curl proofs, preview link. STOP.

## I2 Logging quick wins
Sync badge + waiting list + Sync now; RPE words/colours; Finish sheet: Too easy/Just right/Too hard + pain chips -> flag_for_coach (coach reader + tests); live PR badge. STOP.

## I3 Station board + consistency
One source of truth for station results (decision in session-log), canonical keys, backfill, Progress → Stations (last/best/trend/gap/history), consistency strip, `ls` in watch-plan. STOP.
