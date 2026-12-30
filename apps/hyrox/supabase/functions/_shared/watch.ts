// Watch link logic (docs/watch-api.md). Pure: everything that touches the database or the clock comes in
// through `PlanDeps` / `LogDeps`, so vitest runs it without Deno or Supabase (same pattern as strava/lib.ts).
// Used by the `watch-plan` and `watch-log` Edge Functions.

export const AIM_BYTES = 3072;
export const MAX_PLAN_BYTES = 4096;
export const MAX_LOG_BYTES = 16384;

export interface Result { status: number; body: unknown }
const fail = (status: number, code: string, reason: string): Result => ({ status, body: { ok: false, error: reason, code } });

// ---- token ----

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface TokenInfo { id: string; athlete_id: string; revoked_at: string | null }
export interface TokenDeps {
  findToken(hash: string): Promise<TokenInfo | null>;
  touch(tokenId: string): Promise<void>;
}

/** The athlete behind a valid, not revoked code; null otherwise. A code shorter than 32 characters is never looked up. */
export async function authenticate(token: string | null | undefined, deps: TokenDeps): Promise<string | null> {
  if (!token || token.length < 32) return null;
  const row = await deps.findToken(await sha256Hex(token));
  if (!row || row.revoked_at) return null;
  await deps.touch(row.id).catch(() => undefined); // last_used_at is a courtesy, never a reason to fail
  return row.athlete_id;
}

// ---- stations ----

export const STATION_KEYS = [
  "run", "skierg", "sled_push", "sled_pull", "burpee_broad_jumps", "row", "farmers_carry", "sandbag_lunges",
  "wall_balls", "roxzone",
] as const;
export type StationKey = (typeof STATION_KEYS)[number] | "other";

/** Canonical station key from any name the coach, the phone or the watch uses ("Ski Erg", "ski_erg", "SkiErg 1000 m"). */
export function stationKey(raw: string | null | undefined): StationKey {
  const t = String(raw ?? "").toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return "other";
  if (/\bski\s?erg|\bski\b/.test(t)) return "skierg";
  if (/sled/.test(t) && /pull|drag|rope/.test(t)) return "sled_pull";
  if (/sled/.test(t)) return "sled_push";
  if (/burpee/.test(t)) return "burpee_broad_jumps";
  if (/farmer|carry/.test(t)) return "farmers_carry";
  if (/lunge/.test(t)) return "sandbag_lunges";
  if (/wall\s?ball/.test(t)) return "wall_balls";
  if (/roxzone|rox zone|transition/.test(t)) return "roxzone";
  if (/\brow(ing|er)?\b/.test(t)) return "row";
  if (/^run\b|\brun\b|\brunning\b/.test(t)) return "run";
  return "other";
}

const SHORT: Record<StationKey, string> = {
  run: "Run", skierg: "SkiErg", sled_push: "Sled Push", sled_pull: "Sled Pull", burpee_broad_jumps: "Burpee BJ", row: "Row",
  farmers_carry: "Farmers", sandbag_lunges: "Lunges", wall_balls: "Wall Balls", roxzone: "Roxzone", other: "",
};

const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n).trim());
const cap1 = (s: string) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

// ---- steps ----

export interface Step {
  k: string; n: string; dist?: number; dur?: number; reps?: number; load?: number; pace?: number; rnd?: number; tt?: number; ls?: number; txt?: string
}

interface Seg {
  segment_type?: string; notes?: string | null; station?: string | null; distance_m?: number | null; reps?: number | null; duration_seconds?: number | null;
  load_kg?: number | null; pace_s_per_km?: number | null; split_s_per_500m?: number | null; rest_after_seconds?: number | null;
}
interface Prep { title?: string; duration_seconds?: number | null; distance_m?: number | null; reps?: number | null }
export interface HyroxPayload {
  /** ROXZONE (walking) as its own step between exercises: chosen per session in the plan. */
  roxzone?: boolean | null;
  rounds?: number | null; rest_between_rounds_seconds?: number | null; warmup?: Prep[] | null; cooldown?: Prep[] | null; segments?: Seg[] | null;
}

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);
const int = (v: unknown): number | undefined => { const n = num(v); return n === undefined ? undefined : Math.round(n); };

/** Same station + same distance / reps / load = same variant (what `ls` compares). */
export const variantKey = (station: StationKey, dist?: number | null, reps?: number | null, load?: number | null): string =>
  `${station}|${int(dist) ?? ""}|${int(reps) ?? ""}|${num(load) ?? ""}`;

export const roundsOf = (h: HyroxPayload): number => Math.max(1, Math.min(20, Math.round(h.rounds ?? 1)));

/** The coach's HYROX session as the watch's steps: each round's segments with their rests. Never warm-up, cool-down
 *  or strength. `rnd` = round number (not on rests). `emom` / `amrap` blocks when the plan has them.
 *  With `roxzone`, a `rox` step between two exercises (none first, last or after a rest: the rest is the walk).
 *  `tt` only from numbers the plan gives (run pace x distance, erg split x distance); never invented. */
export function buildSteps(h: HyroxPayload, last: Record<string, number> = {}): Step[] {
  const out: Step[] = [];
  const rounds = roundsOf(h);
  for (let r = 1; r <= rounds; r++) {
    for (const g of h.segments ?? []) {
      if (h.roxzone && out.length && out[out.length - 1].k !== "rest") out.push({ k: "rox", n: "Roxzone", rnd: r });
      if (g.segment_type === "emom" || g.segment_type === "amrap") {
        const b: Step = {
          k: g.segment_type, n: clip(String(g.station ?? "").trim() || g.segment_type.toUpperCase(), 14),
          dur: int(g.duration_seconds), reps: g.segment_type === "emom" ? int(g.reps) : undefined, rnd: r,
        };
        if (g.segment_type === "amrap" && g.notes?.trim()) b.txt = clip(g.notes.trim(), 60);
        out.push(b);
        const rest = int(g.rest_after_seconds);
        if (rest) out.push({ k: "rest", n: "Rest", dur: rest });
        continue;
      }
      const run = g.segment_type === "run";
      const key: StationKey = run ? "run" : stationKey(g.station);
      const dist = int(g.distance_m), reps = int(g.reps), load = num(g.load_kg);
      const s: Step = {
        k: run ? "run" : "stn",
        n: clip(run ? "Run" : SHORT[key] || cap1(String(g.station ?? "Station")), 14),
        dist, dur: int(g.duration_seconds), reps, load, pace: run ? int(g.pace_s_per_km) : undefined, rnd: r,
      };
      if (run && s.pace && dist) s.tt = Math.round((s.pace * dist) / 1000);
      else if (!run && num(g.split_s_per_500m) && dist) s.tt = Math.round((num(g.split_s_per_500m)! * dist) / 500);
      const ls = last[variantKey(key, dist, reps, load)];
      if (ls) s.ls = Math.round(ls);
      out.push(s);
      const rest = int(g.rest_after_seconds);
      if (rest) out.push({ k: "rest", n: "Rest", dur: rest });
    }
    const between = int(h.rest_between_rounds_seconds);
    if (between && r < rounds) out.push({ k: "rest", n: "Rest", dur: between });
  }
  return out;
}

// ---- GET watch-plan ----

export interface PlannedRow { id: string; date: string; kind: string; title: string; time_of_day?: string | null; payload: unknown }
export interface OverrideRow { planned_session_id: string; new_date: string }

export interface PlanDeps extends TokenDeps {
  nowMs(): number;
  /** The athlete's zone at an instant. */
  timezone(athleteId: string, atMs: number): Promise<string>;
  sessionsInRange(athleteId: string, from: string, to: string): Promise<PlannedRow[]>;
  sessionsByIds(athleteId: string, ids: string[]): Promise<PlannedRow[]>;
  overrides(athleteId: string): Promise<OverrideRow[]>;
  /** variantKey -> my last actual seconds (station results, Phase I3). */
  lastActuals(athleteId: string): Promise<Record<string, number>>;
  log(msg: string): void;
}

export interface ZoneChange { from: string; zone: string }

/** The athlete's IANA zone at an instant: the newest change (`athletes.time_zones`) that has begun, else `base`
 *  (`athletes.timezone`). A session keeps the zone of the day it was done; a bad entry is ignored. */
export function zoneAt(changes: ZoneChange[] | null | undefined, base: string, ms: number): string {
  let zone = base, since = -Infinity;
  for (const c of Array.isArray(changes) ? changes : []) {
    const t = Date.parse(c?.from);
    if (!(t <= ms && t >= since)) continue;
    try { new Intl.DateTimeFormat("en-CA", { timeZone: c.zone }); } catch { continue; }
    zone = c.zone;
    since = t;
  }
  return zone;
}

/** YYYY-MM-DD of an instant in an IANA zone. */
export function localDate(ms: number, tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}
export function addDaysIso(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

interface WatchSession { id: string; d: string; t: string; k: string; rounds?: number; steps?: Step[] }
interface PlanDoc { v: 1; gen: string; sessions: WatchSession[] }

/** Trim to the size budget. Over the aim: `ls` and the Roxzone names (the watch shows neither), then `tt`. Over the
 *  cap: whole later days; names are cut only when the first session alone is still too big. */
export function fitPlan(doc: PlanDoc, log: (m: string) => void, aim = AIM_BYTES, cap = MAX_PLAN_BYTES): PlanDoc {
  const each = (fn: (s: Step) => void) => doc.sessions.forEach((s) => s.steps?.forEach(fn));
  const size = () => bytes(doc);
  if (size() <= aim) return doc;
  each((s) => { delete s.ls; if (s.k === "rox") s.n = ""; });
  log(`watch-plan trim: dropped ls (${size()} B)`);
  if (size() > aim) { each((s) => { delete s.tt; }); log(`watch-plan trim: dropped tt (${size()} B)`); }
  while (size() > cap && doc.sessions.length > 1) {
    const dropped = doc.sessions.pop()!;
    log(`watch-plan trim: dropped session ${dropped.id} (${size()} B)`);
  }
  if (size() > cap) { each((s) => { s.n = clip(s.n, 8); }); log(`watch-plan trim: shortened names (${size()} B)`); }
  return doc;
}

export async function handlePlan(token: string | null, deps: PlanDeps): Promise<Result> {
  const athlete = await authenticate(token, deps);
  if (!athlete) return fail(401, "token", "Unknown or revoked watch code.");
  const now = deps.nowMs();
  const tz = await deps.timezone(athlete, now);
  const from = localDate(now, tz), to = addDaysIso(from, 2);

  const moves = new Map((await deps.overrides(athlete)).map((o) => [o.planned_session_id, o.new_date]));
  const moved = [...moves].filter(([, d]) => d >= from && d <= to).map(([id]) => id);
  const rows = new Map<string, PlannedRow>();
  for (const r of await deps.sessionsInRange(athlete, from, to)) rows.set(r.id, r);
  for (const r of moved.length ? await deps.sessionsByIds(athlete, moved) : []) rows.set(r.id, r);

  const day = (r: PlannedRow) => moves.get(r.id) ?? r.date;
  const picked = [...rows.values()].filter((r) => day(r) >= from && day(r) <= to)
    .sort((a, b) => day(a).localeCompare(day(b)) || (a.time_of_day ?? "").localeCompare(b.time_of_day ?? "") || a.id.localeCompare(b.id));

  const last = picked.some((r) => r.kind === "hyrox") ? await deps.lastActuals(athlete) : {};
  const sessions: WatchSession[] = picked.map((r) => {
    const s: WatchSession = { id: r.id, d: day(r), t: clip(r.title, 16), k: r.kind };
    if (r.kind === "hyrox") {
      const h = (r.payload ?? {}) as HyroxPayload;
      const steps = buildSteps(h, last);
      if (steps.length) { s.rounds = roundsOf(h); s.steps = steps; }
    }
    return s;
  });
  const doc = fitPlan({ v: 1, gen: new Date(now).toISOString(), sessions }, deps.log);
  return { status: 200, body: doc };
}

// ---- POST watch-log ----

export interface LogRow {
  athlete_id: string; id: string; planned_session_id: string | null; date: string; kind: "hyrox"; title: string; status: "done";
  started_at: string; ended_at: string; rpe: number | null; notes: string; flag_for_coach: boolean; source: "watch";
  payload: unknown; deleted: boolean; updated_at: string; rid: string;
}

export interface LogDeps extends TokenDeps {
  nowMs(): number;
  timezone(athleteId: string, atMs: number): Promise<string>;
  /** The planned session (title) when it exists in the plan. */
  planned(athleteId: string, sid: string): Promise<{ title: string } | null>;
  existsByRid(athleteId: string, rid: string): Promise<boolean>;
  existsById(athleteId: string, id: string): Promise<boolean>;
  /** Insert unless this (athlete, rid) is already stored; false when it was. */
  insert(row: LogRow): Promise<boolean>;
  /** After a new row: feeds the station results (Phase I3). */
  afterInsert?(row: LogRow): Promise<void>;
  log(msg: string): void;
}

export interface WatchLogBody {
  v: 1; rid: string; sid?: string | null; start: number; end: number; steps: WatchStep[]; undo?: number; rpe?: number | null; done?: number; env?: string;
}
export interface WatchStep { i: number; k: string; n?: string; s: number; dist?: number; hr?: number; hrx?: number; rounds?: number }

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The reason the body is bad, or the body typed. Unknown step kinds are fine (stored as sent). */
export function validateBody(raw: unknown): { ok: true; body: WatchLogBody } | { ok: false; reason: string } {
  const bad = (reason: string) => ({ ok: false as const, reason });
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return bad("body must be a JSON object");
  const b = raw as Record<string, unknown>;
  if (b.v !== 1) return bad("v must be 1");
  if (typeof b.rid !== "string" || !/^[\w.:-]{1,40}$/.test(b.rid)) return bad("rid must be 1-40 characters (letters, digits, . _ : -)");
  if (b.sid != null && (typeof b.sid !== "string" || b.sid.length === 0 || b.sid.length > 64)) return bad("sid must be a session id or null");
  if (!isNum(b.start) || b.start < 1_000_000_000) return bad("start must be unix seconds");
  if (!isNum(b.end) || b.end < b.start) return bad("end must be unix seconds, not before start");
  if (b.end - b.start > 172_800) return bad("session longer than 48 h");
  if (!Array.isArray(b.steps)) return bad("steps must be an array");
  if (b.steps.length > 200) return bad("more than 200 steps");
  for (const [n, s] of (b.steps as unknown[]).entries()) {
    const x = s as Record<string, unknown> | null;
    if (typeof x !== "object" || x === null) return bad(`steps[${n}] must be an object`);
    if (!Number.isInteger(x.i) || (x.i as number) < 0 || (x.i as number) > 999) return bad(`steps[${n}].i must be an integer 0-999`);
    if (typeof x.k !== "string" || x.k.length === 0 || x.k.length > 12) return bad(`steps[${n}].k must be a short string`);
    if (x.n != null && (typeof x.n !== "string" || x.n.length > 40)) return bad(`steps[${n}].n must be a string up to 40 characters`);
    if (!isNum(x.s) || x.s < 0 || x.s > 86_400) return bad(`steps[${n}].s must be seconds 0-86400`);
    if (x.rounds != null && (!Number.isInteger(x.rounds) || (x.rounds as number) < 0 || (x.rounds as number) > 1000)) return bad(`steps[${n}].rounds must be an integer >= 0`);
    for (const f of ["dist", "hr", "hrx"] as const)
      if (x[f] != null && (!isNum(x[f]) || (x[f] as number) < 0 || (x[f] as number) > 100_000)) return bad(`steps[${n}].${f} must be a number >= 0`);
  }
  if (b.done != null && b.done !== 0 && b.done !== 1) return bad("done must be 0 or 1");
  if (b.env != null && (typeof b.env !== "string" || b.env.length > 8)) return bad("env must be a short string (tm or out)");
  if (b.undo != null && (!Number.isInteger(b.undo) || (b.undo as number) < 0)) return bad("undo must be an integer >= 0");
  if (b.rpe != null && (!Number.isInteger(b.rpe) || (b.rpe as number) < 1 || (b.rpe as number) > 10)) return bad("rpe must be 1-10 or null");
  return { ok: true, body: b as unknown as WatchLogBody };
}

export async function handleLog(token: string | null, bodyText: string, deps: LogDeps): Promise<Result> {
  const athlete = await authenticate(token, deps);
  if (!athlete) return fail(401, "token", "Unknown or revoked watch code.");
  if (new TextEncoder().encode(bodyText).length > MAX_LOG_BYTES) return fail(413, "too_large", `Body over ${MAX_LOG_BYTES} bytes.`);
  let raw: unknown;
  try { raw = JSON.parse(bodyText); } catch { return fail(400, "bad_body", "Body is not valid JSON."); }
  const v = validateBody(raw);
  if (!v.ok) return fail(400, "bad_body", v.reason);
  const body = v.body;
  const ok: Result = { status: 200, body: { ok: true, rid: body.rid } };

  if (await deps.existsByRid(athlete, body.rid)) return ok; // resend: same answer, nothing written

  const planned = body.sid ? await deps.planned(athlete, body.sid) : null;
  // The app's own id for a planned session's log, so Today / Plan / Log show it as done. If that id is taken
  // (the athlete logged it by hand, or ran it twice) the watch log is kept as its own row.
  const own = planned && body.sid ? `log_${body.sid}` : null;
  const id = own && !(await deps.existsById(athlete, own)) ? own : `watch_${body.rid}`;
  const tz = await deps.timezone(athlete, body.start * 1000); // the day it was done, not the day it arrives
  const now = new Date(deps.nowMs()).toISOString();
  // Ended early (done = 0): still a done log, but the coach is told. N = the last entry's i + 1 (1 when there are no steps).
  const endedEarly = body.done === 0;
  const row: LogRow = {
    athlete_id: athlete, id, planned_session_id: planned ? body.sid ?? null : null, date: localDate(body.start * 1000, tz),
    kind: "hyrox", title: planned?.title ?? "HYROX session (watch)", status: "done",
    started_at: new Date(body.start * 1000).toISOString(), ended_at: new Date(body.end * 1000).toISOString(),
    rpe: body.rpe ?? null, notes: endedEarly ? `ended early at step ${(body.steps.at(-1)?.i ?? 0) + 1}` : "", flag_for_coach: endedEarly, source: "watch", payload: body, deleted: false, updated_at: now, rid: body.rid,
  };
  if (await deps.insert(row)) await deps.afterInsert?.(row);
  return ok;
}

// ---- station results (Phase I3) ----
// One source of truth: derived from `session_logs` (no second table to keep in step). The same function reads
// the phone's logs (payload.items), the watch's (payload.steps) and, through `variantKey`, matches the plan's
// steps. The app runs it over its local logs (works offline); `watch-plan` runs it for `ls`.

export const stationName = (k: StationKey, raw?: string | null): string => SHORT[k] || cap1(String(raw ?? "Other"));

export interface StationResult {
  station: StationKey; label: string; dist: number | null; reps: number | null; load: number | null;
  seconds: number; date: string; at: string; logId: string; source: string;
}
export interface ResultLog {
  id: string; date: string; kind: string; status: string; deleted?: boolean; source: string; started_at?: string | null; payload: unknown;
}
interface PhoneItem {
  section?: string; segment_type?: string; station?: string | null; label?: string; done?: boolean; duration_seconds?: number | null;
  distance_meters?: number | null; reps?: number | null; weight_kg?: number | null;
  ph?: { weight_kg?: number | null; reps?: number | null; distance_meters?: number | null } | null;
}
interface WatchLogStep { i: number; k: string; n?: string; s: number; dist?: number }

const orNull = (v: unknown): number | null => num(v) ?? null;
const planned = (v: unknown, actual: unknown) => orNull(v) ?? orNull(actual);

/** A mark on a log (`payload.mark`): "test" = a try-out of the app or the watch, never a fitness test (those are training and count): never counts (load, station times, last, trend, BEST);
 *  "no_times" = the load counts, the station times do not. */
export type LogMark = "test" | "no_times";

/** The timed station / run results of one done HYROX log. None for a marked log, nor for a watch session without
 *  ROXZONE steps: its times include walking. `plannedSession` (the coach's session) gives a watch
 *  step its planned distance / reps / load; without it the measured distance is used. */
export function resultsFromLog(log: ResultLog, plannedSession?: HyroxPayload | null): StationResult[] {
  if (log.kind !== "hyrox" || log.status !== "done" || log.deleted) return [];
  const base = { date: log.date, at: log.started_at ?? log.date, logId: log.id, source: log.source };
  const p = (log.payload ?? {}) as { items?: PhoneItem[]; steps?: WatchLogStep[]; mark?: string | null };
  if (p.mark === "test" || p.mark === "no_times") return [];
  if (p.steps && !plannedSession?.roxzone && !p.steps.some((s) => s.k === "rox")) return [];
  const out: StationResult[] = [];
  for (const it of p.items ?? []) {
    const secs = num(it.duration_seconds);
    // Stations and runs only: warm-up / cool-down, prep and other exercises of a block (strength, drills) are not results.
    if (!it.done || !secs || it.section || it.segment_type === "prep" || it.segment_type === "exercise") continue;
    const run = it.segment_type === "run";
    const station: StationKey = run ? "run" : stationKey(it.station ?? it.label);
    out.push({
      ...base, station, label: String(it.station ?? it.label ?? ""), seconds: Math.round(secs),
      dist: planned(it.ph?.distance_meters, it.distance_meters), reps: run ? null : planned(it.ph?.reps, it.reps),
      load: run ? null : planned(it.ph?.weight_kg, it.weight_kg),
    });
  }
  const plan = plannedSession ? buildSteps(plannedSession) : [];
  for (const st of p.steps ?? []) {
    const secs = num(st.s);
    if (!secs || !["run", "stn", "rox"].includes(st.k)) continue;
    const station: StationKey = st.k === "run" ? "run" : st.k === "rox" ? "roxzone" : stationKey(st.n);
    const ps = plan[st.i];
    const same = ps && (ps.k === "run" ? "run" : stationKey(ps.n)) === station;
    out.push({
      ...base, station, label: st.n ?? "", seconds: Math.round(secs), dist: same ? ps.dist ?? null : orNull(st.dist),
      reps: same ? ps.reps ?? null : null, load: same ? ps.load ?? null : null,
    });
  }
  return out;
}

/** My newest actual seconds per variant (what `ls` carries). Results may come in any order. */
export function lastBySteps(results: StationResult[]): Record<string, number> {
  const out: Record<string, number> = {};
  const seen: Record<string, string> = {};
  for (const r of results) {
    const k = variantKey(r.station, r.dist, r.reps, r.load);
    if (!(k in seen) || r.at > seen[k]) { seen[k] = r.at; out[k] = r.seconds; }
  }
  return out;
}
