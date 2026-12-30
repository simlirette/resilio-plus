# Watch API contract (v1, final 2026-12-02)

Between the HYROX TRAININGS watch app (repo `hyrox-watch`) and two Supabase Edge Functions (repo `resilio-plus`): `watch-plan` and `watch-log`.
Changes must be additive. Both sides ignore keys they do not know.

## Auth

- Header `X-Watch-Token: <token>` on every request.
- Token: at least 32 random characters, created in the iPhone app, shown once, stored only as SHA-256 in
  `watch_tokens` (`id`, `athlete_id`, `label`, `token_hash`, `created_at`, `last_used_at`, `revoked_at`).
- Both functions skip Supabase's JWT check and validate the token themselves.
- Never the service-role key or a user JWT on the watch.
- Unknown or revoked token → 401.

## GET /functions/v1/watch-plan

200, JSON:

```json
{ "v": 1, "gen": "2026-12-02T06:00:00Z",
  "sessions": [
    { "id": "abc123", "d": "2026-12-02", "t": "HYROX TRAINING", "k": "hyrox", "rounds": 4,
      "steps": [
        { "k": "run",  "n": "Run",     "dist": 1000, "pace": 270, "rnd": 1 },
        { "k": "rox",  "n": "Roxzone", "tt": 40, "rnd": 1 },
        { "k": "stn",  "n": "SkiErg",  "dist": 1000, "tt": 250, "ls": 262, "rnd": 1 },
        { "k": "rest", "n": "Rest",    "dur": 90 },
        { "k": "emom", "n": "Burpees", "dur": 600, "reps": 12 },
        { "k": "amrap","n": "AMRAP",   "dur": 720, "txt": "10 wall balls, 10 burpees" }
      ] },
    { "id": "def456", "d": "2026-12-03", "t": "Upper body", "k": "strength" },
    { "id": "ghi789", "d": "2026-12-04", "t": "Easy run",   "k": "run" }
  ] }
```

- Days: today and the next 2, in the athlete's timezone.
- HYROX sessions carry `steps`. Other kinds (`strength`, `run`) carry only `id`, `d`, `t`, `k`: the watch shows "strength day" / "run day".

### Session keys

| Key | Required | Meaning |
|---|---|---|
| `id` | yes | Planned session id, sent back as `sid` |
| `d` | yes | Date `YYYY-MM-DD` |
| `t` | yes | Title |
| `k` | yes | `hyrox`, `strength` or `run` |
| `rounds` | no | Number of rounds in the session |
| `steps` | HYROX only | Ordered steps |

### Step keys

| Key | Required | Meaning |
|---|---|---|
| `k` | yes | `run`, `stn` (station or any other non-run exercise), `rest`, `work` (timed effort), `rox` (Roxzone), `emom`, `amrap` |
| `n` | yes | Short display name, ≤ 14 characters |
| `dist` | no | Meters |
| `dur` | no | Seconds. Block length for `emom` and `amrap` |
| `reps` | no | Repetitions. Repetitions per minute for `emom` |
| `load` | no | kg |
| `pace` | no | Goal pace, s/km |
| `rnd` | no | Round number, starting at 1 |
| `tt` | no | Goal time in seconds for the step. ONLY when the coach's plan gives one, never invented |
| `ls` | no | My last actual seconds on the same step (same station and same dist/reps/load). Data, not a goal |
| `txt` | no | `amrap` only: what one round contains, short text |

Never sent: warm-up, cool-down, strength steps.

### Size

Aim for ≤ 3 KB, hard cap 4 KB. Over the aim: drop `ls` and the names of `rox` steps (`n: ""`), then `tt`. Over the cap: drop whole later days; shorten
`n` only when the first session alone is still over it. Log when trimming happens.

### ROXZONE

A choice per session: `roxzone: true` in the planned session (race simulations and tests). The server then puts a `rox` step between two exercises:
never first, last or after a rest. Off: no `rox` step; station times include the walk, so they never count for last, trend or BEST.

`payload.mark` on a log (set by the phone or the coach, never by the watch): `test` = a try-out of the app or the watch, counts for nothing. A fitness
test is training, never marked: its load and station times count. `no_times` = the load counts, the station times do not.

## POST /functions/v1/watch-log

Body, JSON:

```json
{ "v": 1, "rid": "6b0e9a2b-1f3c5a77", "sid": "abc123", "start": 1796137387, "end": 1796139187,
  "steps": [
    { "i": 0, "k": "run", "n": "Run",     "s": 262, "dist": 1000, "hr": 158, "hrx": 171 },
    { "i": 1, "k": "rox", "n": "Roxzone", "s": 44,  "hr": 161, "hrx": 168 },
    { "i": 5, "k": "amrap", "n": "AMRAP", "s": 720, "rounds": 6, "hr": 165, "hrx": 179 }
  ],
  "undo": 1, "rpe": null, "done": 1, "env": "tm" }
```

| Key | Required | Meaning |
|---|---|---|
| `v` | yes | 1 |
| `rid` | yes | Unique result id made on the watch, ≤ 40 characters |
| `sid` | yes, nullable | Planned session id, or `null` |
| `start`, `end` | yes | Unix seconds, UTC |
| `steps` | yes | Steps done, in order. May be empty |
| `steps[].i` | yes | Step index in the planned session, starting at 0. At most once each |
| `steps[].k`, `steps[].n` | yes | Kind and name, copied from the plan |
| `steps[].s` | yes | Actual seconds, pauses excluded |
| `steps[].dist` | no | Meters. Only when measured, or the treadmill goal distance |
| `steps[].hr`, `steps[].hrx` | no | Average and maximum heart rate |
| `steps[].rounds` | no | `amrap` only: rounds completed |
| `undo` | yes | Number of undos |
| `rpe` | yes, nullable | Effort 1–10, or `null` (always `null` until the watch has its effort screen) |
| `done` | yes | `1` = every step finished, `0` = ended early |
| `env` | no | Where the runs were done: `tm` treadmill, `out` outdoor |

### What the server does

- Idempotent upsert on `rid`: a resend gets the same answer and writes nothing twice.
- Writes one `session_logs` row: source `watch`, kind `hyrox`, status `done`, `planned_session_id` = `sid` when it exists, payload = body.
  Feeds station results (Phase I3).
- `done: 0`: still logged with status `done`, and sets `flag_for_coach` with the note "ended early at step N".
  N = last entry's `i` + 1 (1 when `steps` is empty).

### Answers

| Status | When | Body |
|---|---|---|
| 200 | Stored, or already stored | `{ "ok": true, "rid": "<same rid>" }` |
| 400 | Bad body | `{ "ok": false, "error": "<reason>" }` |
| 401 | Unknown or revoked token | `{ "ok": false, "error": "<reason>" }` |
| 413 | Body over 16 KB | `{ "ok": false, "error": "<reason>" }` |

The watch deletes a result only on 200 with `ok: true` and the same `rid`. Anything else: it keeps the result and retries later.
