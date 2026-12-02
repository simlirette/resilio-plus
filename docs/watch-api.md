# Watch API (identical in the hyrox-watch repo; any change must be made in both)

Base: `https://<project>.supabase.co/functions/v1`. Auth: header `X-Watch-Token: <code>`. The code is >= 32 random
characters, made in the app (Settings -> Watch), shown once, stored only as SHA-256 in `watch_tokens`. Both
functions skip Supabase's JWT check and validate the code themselves. Unknown or revoked code -> 401.

## GET /watch-plan -> 200
`{ "v":1, "gen":"<ISO time>", "sessions":[ { "id","d","t","k","steps":[...] } ] }`
- Days: today + next 2 in the athlete's time zone (`athletes.timezone`). Planned dates, with the athlete's moves applied.
- HYROX sessions carry `steps`; strength and run sessions carry only `id,d,t,k` (the watch shows "strength day" / "run day").
- Step: `k` (run|stn|rest|work|rox), `n` (<= 14 chars), `dist` m, `dur` s, `reps`, `load` kg, `pace` s/km.
  Optional: `tt` = target seconds, only when the coach's plan gives one (never invented); `ls` = my last actual seconds on the
  same step (same station + dist/reps/load): data, not a target.
- The watch ignores unknown keys. Aim <= 3 KB, hard cap 4 KB. Trim order: drop `ls`, then `tt`, then shorten `n`; trimming is logged.

## POST /watch-log
```json
{ "v":1, "rid":"<unique id made on the watch>", "sid":"<planned session id or null>", "start":1796137387, "end":1796139187,
  "steps":[ { "i":0, "k":"run", "n":"Run", "s":262, "dist":1000, "hr":158, "hrx":171 } ], "undo":1, "rpe":7 }
```
`i` = step index in the planned session, `s` = actual seconds, `hr`/`hrx` = average/max heart rate, `dist` only when measured.
Idempotent on `rid`: a resend gets the same answer and writes nothing twice. Writes one `session_logs` row (source `watch`,
kind `hyrox`, status `done`, `planned_session_id` = `sid` when that session exists, `payload` = the body).
- 200 `{ "ok":true, "rid":"..." }` (the watch deletes its result only on this answer with its rid)
- 400 bad body (with reason), 401 token, 413 body > 16 KB.
