// Session log model: create a log from a planned session and apply edits.
// Every function is pure and returns a new log with `updated_at = now` (last-write-wins key).
import type { ExercisePick } from "./bank";
import { cap, roundKg } from "./dates";
import { prepTarget, segmentTarget } from "./plan";
import type { RunDetail } from "../../supabase/functions/strava/lib";
import type {
  Feel, HyroxItem, HyroxPrep, HyroxSession, LastEntry, LastIndex, LogExercise, LogSet, PlannedExercise, Section, SessionLog, SessionRef, StrengthSession,
} from "./types";

// ---- sections (Warm-up / Workout / Cool-down) ----

const SECTIONS: Section[] = ["warmup", "main", "cooldown"];
export const SECTION_LABEL: Record<Section, string> = { warmup: "Warm-up", main: "Workout", cooldown: "Cool-down" };

/** The coach's explicit section wins (V2); until then: mobility / "Warm-up…" notes → warm-up,
 *  cooldown / "Cool-down…" notes → cool-down, everything else → workout. */
export function inferSection(e: Pick<PlannedExercise, "kind" | "notes" | "section">): Section {
  if (e.section && SECTIONS.includes(e.section)) return e.section;
  const kind = (e.kind ?? "").toLowerCase();
  const notes = (e.notes ?? "").trim().toLowerCase();
  if (kind === "mobility" || /^warm[- ]?up/.test(notes)) return "warmup";
  if (kind === "cooldown" || kind === "cool-down" || /^cool[- ]?down/.test(notes)) return "cooldown";
  return "main";
}

export interface Block { section: Section; label: string; items: { e: LogExercise; ei: number }[] }

/** Exercises grouped by block. All three blocks are always shown (design 01), even empty, so a warm-up or a
 *  cool-down can be logged when the plan has none. */
export function exerciseBlocks(log: SessionLog): Block[] {
  const ex = log.payload.exercises ?? [];
  return SECTIONS.map((section) => ({
    section, label: SECTION_LABEL[section],
    items: ex.map((e, ei) => ({ e, ei })).filter(({ e }) => (e.section ?? "main") === section),
  }));
}

/** kg placeholder: the planned / last weight, "BW" for bodyweight work, "—" for timed work. */
export function kgPlaceholder(x: LogSet): number | string {
  if (x.ph?.weight_kg != null) return x.ph.weight_kg;
  return x.ph?.duration_seconds ? "—" : "BW";
}

type Ph = NonNullable<LogSet["ph"]>;
export interface EditResult { log: SessionLog; rest: number | null }

const DEFAULT_REST = 120;

const emptySet = (type: string, ph: Ph): LogSet => ({
  type, weight_kg: null, reps: null, duration_seconds: null, distance_meters: null, done: false, ph,
});

function skeleton(ref: SessionRef, now: string): SessionLog {
  return {
    id: ref.logId, planned_session_id: ref.planned ? ref.id : null, date: ref.date, kind: ref.kind, title: ref.title,
    status: "in_progress", started_at: now, ended_at: null, rpe: null, notes: "", flag_for_coach: false,
    source: "app", payload: {}, deleted: false, updated_at: now,
  };
}

function strengthExercises(s: StrengthSession, last: LastIndex): LogExercise[] {
  return s.exercises.map((e) => {
    const lw = e.exercise_template_id ? last[e.exercise_template_id]?.sets[0] : undefined;
    const kg = roundKg(e.load_kg ?? lw?.weight_kg);
    const reps = lw?.reps ?? e.rep_range?.[0] ?? null;
    const sets: LogSet[] = [];
    for (let i = 0; i < (e.warmup_sets ?? 0); i++)
      sets.push(emptySet("warmup", { weight_kg: kg ? Math.round(kg * 0.6 * 2) / 2 : null, reps, duration_seconds: null }));
    for (let i = 0; i < (e.sets || 1); i++)
      sets.push(emptySet("normal", {
        weight_kg: kg, reps: e.duration_seconds ? null : reps, duration_seconds: e.duration_seconds ?? null,
      }));
    return { template_id: e.exercise_template_id, title: e.title, section: inferSection(e), target: { ...e }, sets };
  });
}

function prepItems(list: HyroxPrep[] | null | undefined, section: "warmup" | "cooldown"): HyroxItem[] {
  return (list ?? []).map((p, j) => ({
    section, round: 0, segment_index: j, segment_type: "prep", station: null, label: p.title,
    target_text: prepTarget(p), notes: p.notes ?? "", rest_seconds: 0,
    ph: { weight_kg: null, reps: p.reps ?? null, distance_meters: p.distance_m ?? null },
    weight_kg: null, reps: null, distance_meters: null, duration_seconds: null, done: false,
  }));
}

/** Warm-up items, the rounds, then cool-down items: one list, so "current" walks them in order. */
function hyroxItems(h: HyroxSession): HyroxItem[] {
  const items: HyroxItem[] = prepItems(h.warmup, "warmup");
  for (let r = 1; r <= (h.rounds || 1); r++)
    h.segments.forEach((g, j) => items.push({
      round: r, segment_index: j, segment_type: g.segment_type, station: g.station ?? null,
      label: g.segment_type === "run" ? "Run" : cap(g.station), target_text: segmentTarget(g),
      notes: g.notes ?? "", rest_seconds: g.rest_after_seconds ?? 0,
      ph: { weight_kg: g.load_kg ?? null, reps: g.reps ?? null, distance_meters: g.distance_m ?? null },
      weight_kg: null, reps: null, distance_meters: null, duration_seconds: null, done: false,
    }));
  return [...items, ...prepItems(h.cooldown, "cooldown")];
}

export function newPlannedLog(ref: SessionRef, last: LastIndex, now: string): SessionLog {
  const l = skeleton(ref, now);
  if (ref.kind === "strength") l.payload = { exercises: ref.planned ? strengthExercises(ref.planned as StrengthSession, last) : [] };
  else if (ref.kind === "hyrox") l.payload = { items: ref.planned ? hyroxItems(ref.planned as HyroxSession) : [] };
  else l.payload = { distance_km: null, duration_seconds: null };
  return l;
}

export type ExtraKind = "strength" | "hyrox" | "run";
const EXTRA_TITLE: Record<ExtraKind, string> = { strength: "Extra session", hyrox: "Extra HYROX session", run: "Extra run" };

/** A session the plan didn't include: its own id is its log id. */
export function extraRef(date: string, id: string, kind: ExtraKind): SessionRef {
  return { id, date, kind, title: EXTRA_TITLE[kind], time: null, planned: null, logId: id };
}

export function newExtraLog(date: string, id: string, now: string, kind: ExtraKind = "strength"): SessionLog {
  return newPlannedLog(extraRef(date, id, kind), {}, now);
}

/** "+ Plan a session": a lifting / HYROX session the athlete builds for a day, started later (status planned). */
export function newSelfPlan(date: string, id: string, now: string, kind: "strength" | "hyrox", name: string): SessionLog {
  const l = newExtraLog(date, id, now, kind);
  return { ...l, status: "planned", started_at: null, title: name.trim() || l.title };
}

/** START a self-planned session: what was typed as a target becomes the placeholder of the live workout (values
 *  cleared), it runs from now and moves to today. Anything but a planned log is returned unchanged. */
export function startPlanned(log: SessionLog, now: string, today: string): SessionLog {
  if (log.status !== "planned") return log;
  return edit(log, now, (l) => {
    for (const e of l.payload.exercises ?? [])
      e.sets = e.sets.map((s) => ({
        ...s, done: false, weight_kg: null, reps: null, duration_seconds: null,
        ph: { weight_kg: s.weight_kg ?? s.ph?.weight_kg ?? null, reps: s.reps ?? s.ph?.reps ?? null,
          duration_seconds: s.duration_seconds ?? s.ph?.duration_seconds ?? null },
      }));
    for (const x of l.payload.items ?? []) {
      x.ph = { weight_kg: x.weight_kg ?? x.ph.weight_kg, reps: x.reps ?? x.ph.reps, distance_meters: x.distance_meters ?? x.ph.distance_meters,
        duration_seconds: x.duration_seconds ?? x.ph.duration_seconds ?? null };
      Object.assign(x, { weight_kg: null, reps: null, distance_meters: null, duration_seconds: null, done: false });
    }
    Object.assign(l, { status: "in_progress", started_at: now, ended_at: null, date: today });
  });
}

const MAX_ROUNDS = 10;

/** Planning a HYROX session: round 1's stations repeated for n rounds (1..10). Warm-up / cool-down items stay. */
export function repeatRounds(log: SessionLog, n: number, now: string): SessionLog {
  const rounds = Math.min(MAX_ROUNDS, Math.max(1, Math.round(n) || 1));
  return edit(log, now, (l) => {
    const items = itemsOf(l);
    const prep = items.filter((x) => x.section);
    const first = items.filter((x) => !x.section && x.round === 1);
    const out = [...first];
    for (let r = 2; r <= rounds; r++) out.push(...first.map((x) => ({ ...structuredClone(x), round: r, done: false, duration_seconds: null })));
    out.forEach((x, i) => { x.segment_index = i; });
    l.payload.items = [...prep.filter((x) => x.section === "warmup"), ...out, ...prep.filter((x) => x.section === "cooldown")];
  });
}

export function markMissed(ref: SessionRef, existing: SessionLog | null, reason: string | null, now: string): SessionLog {
  const base = existing ?? skeleton(ref, now);
  return {
    ...base, status: "missed", flag_for_coach: true, notes: reason || existing?.notes || "",
    started_at: null, ended_at: now, payload: {}, deleted: false, updated_at: now,
  };
}

/** LOG from Strava: the planned run is done with the Strava run's numbers (source = strava). The log
 *  is dated on the day the run was done. A note already written stays. */
export function stravaLog(ref: SessionRef, run: RunDetail, existing: SessionLog | null, now: string): SessionLog {
  const base = existing && !existing.deleted ? existing : skeleton(ref, now);
  return {
    ...base, date: run.local.slice(0, 10), status: "done", source: "strava",
    started_at: run.start, ended_at: new Date(Date.parse(run.start) + run.elapsed_s * 1000).toISOString(),
    flag_for_coach: base.status === "missed" ? false : base.flag_for_coach, deleted: false, updated_at: now,
    payload: {
      distance_km: run.distance_km, duration_seconds: run.moving_s, strava_id: run.id, pace_s_per_km: run.pace_s_per_km,
      avg_hr: run.avg_hr, max_hr: run.max_hr, laps: run.laps, splits: run.splits,
    },
  };
}

// ---- helpers ----

function edit(log: SessionLog, now: string, fn: (l: SessionLog) => void): SessionLog {
  const l = structuredClone(log);
  fn(l);
  l.updated_at = now;
  return l;
}
const exOf = (l: SessionLog) => l.payload.exercises ?? (l.payload.exercises = []);
const itemsOf = (l: SessionLog) => l.payload.items ?? (l.payload.items = []);

// ---- strength ----

export function updateSet(log: SessionLog, ei: number, si: number, patch: Partial<LogSet>, now: string): SessionLog {
  return edit(log, now, (l) => Object.assign(exOf(l)[ei].sets[si], patch));
}

/** Planned by duration (e.g. Air Bike 4:00): the set keeps its ▶ / ■ timer and saves its time. */
export const isTimed = (e: Pick<LogExercise, "target" | "sets">): boolean =>
  !!e.target?.duration_seconds || e.sets.some((s) => !!s.ph?.duration_seconds);

/** Band work: no kg column. The name says band, or the coach planned 0 kg. Bodyweight exercises with
 *  optional added weight (dips, pull-ups, Nordics) are not band work: they keep the kg box ("BW"). */
export const isBand = (e: Pick<LogExercise, "title" | "target">): boolean =>
  /\bband/i.test(e.title) || e.target?.load_kg === 0;

/** ✓ (or ■ on a timed set): the set is done, empty kg / reps take the scheduled values (empty = "I did
 *  what was planned"; bodyweight and band stay null). Only a timed exercise saves the set's time. */
export function completeSet(log: SessionLog, ei: number, si: number, now: string, seconds: number | null = null): EditResult {
  let rest: number | null = null;
  const out = edit(log, now, (l) => {
    const e = exOf(l)[ei], x = e.sets[si];
    x.duration_seconds = isTimed(e) ? seconds : null;
    x.done = true;
    if (!isBand(e)) x.weight_kg ??= x.ph?.weight_kg ?? null;
    x.reps ??= x.ph?.reps ?? null;
    rest = e.target?.rest_seconds || DEFAULT_REST;
  });
  return { log: out, rest };
}

export interface DroppedDuration { exercise: string; set: number; seconds: number }

/** Per-set times on exercises not planned by duration (left by the old set timer) are dropped.
 *  The whole-workout duration is kept. Returns what was removed, for the cleanup dry run. */
export function dropSetDurations(log: SessionLog): { log: SessionLog; dropped: DroppedDuration[] } {
  const dropped: DroppedDuration[] = [];
  if (log.kind !== "strength" || !log.payload.exercises) return { log, dropped };
  const l = structuredClone(log);
  for (const e of l.payload.exercises!) {
    if (isTimed(e)) continue;
    e.sets.forEach((x, si) => {
      if (x.duration_seconds == null) return;
      dropped.push({ exercise: e.title, set: si + 1, seconds: x.duration_seconds });
      x.duration_seconds = null;
    });
  }
  return { log: dropped.length ? l : log, dropped };
}

/** "Undo this set?": back to not started. Typed kg / reps are kept (still editable). */
export function undoSet(log: SessionLog, ei: number, si: number, now: string): SessionLog {
  return edit(log, now, (l) => {
    const x = exOf(l)[ei].sets[si];
    x.done = false;
    x.duration_seconds = null;
  });
}

export function addSet(log: SessionLog, ei: number, now: string): SessionLog {
  return edit(log, now, (l) => {
    const e = exOf(l)[ei], p = e.sets.at(-1);
    e.sets.push(emptySet("normal", {
      weight_kg: roundKg(p?.weight_kg ?? p?.ph?.weight_kg),
      reps: p?.reps ?? p?.ph?.reps ?? null,
      duration_seconds: p?.ph?.duration_seconds ?? null,
    }));
  });
}

export function removeSet(log: SessionLog, ei: number, now: string): SessionLog {
  return edit(log, now, (l) => { exOf(l)[ei].sets.pop(); });
}

export function removeExercise(log: SessionLog, ei: number, now: string): SessionLog {
  return edit(log, now, (l) => { exOf(l).splice(ei, 1); });
}

/** The history entry whose title matches a typed name (case ignored): [template id, entry]. */
const findLast = (last: LastIndex, title: string) =>
  Object.entries(last).find(([, v]) => v.title.toLowerCase() === title.toLowerCase());

/** A picked exercise (picker) or a typed name (history match by title, as before). */
function resolvePick(pick: string | ExercisePick, last: LastIndex): { id: string | null; title: string; hist: LastEntry | undefined } {
  if (typeof pick !== "string") return { id: pick.template_id, title: pick.title.trim(), hist: pick.template_id ? last[pick.template_id] : undefined };
  const t = pick.trim();
  const hit = findLast(last, t);
  return { id: hit?.[0] ?? null, title: hit?.[1].title ?? t, hist: hit?.[1] };
}

export function addExercise(log: SessionLog, pick: string | ExercisePick, last: LastIndex, now: string, section: Section = "main"): SessionLog {
  const { id, title, hist } = resolvePick(pick, last);
  if (!title) return log;
  const lw = hist?.sets[0];
  const ph: Ph = { weight_kg: roundKg(lw?.weight_kg), reps: lw?.reps ?? null, duration_seconds: null };
  return edit(log, now, (l) => {
    exOf(l).push({
      template_id: id, title, section, added: true, target: null,
      sets: [emptySet("normal", { ...ph }), emptySet("normal", { ...ph })],
    });
  });
}

/** Replace an exercise in this workout only (the plan is not touched). The new exercise gets the not-done sets
 *  with the same type and planned reps / time, kg from its own history (else BW), and the plan's rep range / RIR /
 *  rest. Done sets stay with the old exercise and the new one goes right below it; with none done it takes the
 *  old one's place. `replaces` names the planned exercise so the coach can read the swap. */
export function replaceExercise(log: SessionLog, ei: number, pick: string | ExercisePick, last: LastIndex, now: string): SessionLog {
  const { id, title: t, hist } = resolvePick(pick, last);
  const old = log.payload.exercises?.[ei];
  const left = old?.sets.filter((s) => !s.done) ?? [];
  if (!old || !t || !left.length) return log;
  const kg = roundKg(hist?.sets[0]?.weight_kg);
  const nu: LogExercise = {
    template_id: id, title: t, section: old.section ?? "main",
    target: old.target ? { ...old.target, exercise_template_id: id, title: t, load_kg: null, notes: null } : null,
    sets: left.map((s) => emptySet(s.type, {
      weight_kg: s.type === "warmup" && kg ? Math.round(kg * 0.6 * 2) / 2 : kg,
      reps: s.ph?.reps ?? null, duration_seconds: s.ph?.duration_seconds ?? null,
    })),
  };
  if (old.added) nu.added = true;
  else nu.replaces = old.replaces ?? { template_id: old.template_id, title: old.title };
  return edit(log, now, (l) => {
    const ex = exOf(l);
    if (left.length === old.sets.length) ex[ei] = nu;
    else {
      ex[ei].sets = ex[ei].sets.filter((s) => s.done);
      ex.splice(ei + 1, 0, nu);
    }
  });
}

/** Move exercise `from` to position `pos` of `section` (counted without the moved one; past the end = last).
 *  The list stays in section order. The same place returns the log unchanged. */
export function moveExercise(log: SessionLog, from: number, section: Section, pos: number, now: string): SessionLog {
  const src = log.payload.exercises ?? [];
  if (!src[from]) return log;
  const secOf = (i: number): Section => (i === from ? section : src[i].section ?? "main");
  const order = src.map((_, i) => i).filter((i) => i !== from);
  const inSec = order.filter((i) => secOf(i) === section);
  const at = pos < inSec.length ? order.indexOf(inSec[Math.max(0, pos)])
    : inSec.length ? order.indexOf(inSec[inSec.length - 1]) + 1 : order.length;
  order.splice(at, 0, from);
  const sorted = order.map((i, k) => [i, k] as const)
    .sort((x, y) => SECTIONS.indexOf(secOf(x[0])) - SECTIONS.indexOf(secOf(y[0])) || x[1] - y[1]).map(([i]) => i);
  if ((src[from].section ?? "main") === section && sorted.indexOf(from) === from) return log;
  return edit(log, now, (l) => {
    const ex = exOf(l);
    const out = sorted.map((i) => ex[i]);
    ex[from].section = section;
    ex.splice(0, ex.length, ...out);
  });
}

// ---- HYROX ----

export function updateItem(log: SessionLog, i: number, patch: Partial<HyroxItem>, now: string): SessionLog {
  return edit(log, now, (l) => Object.assign(itemsOf(l)[i], patch));
}

const fillItem = (x: HyroxItem) => {
  x.weight_kg ??= x.ph.weight_kg;
  x.reps ??= x.ph.reps;
  x.distance_meters ??= x.ph.distance_meters;
};

export function toggleItem(log: SessionLog, i: number, now: string): EditResult {
  let rest: number | null = null;
  const out = edit(log, now, (l) => {
    const x = itemsOf(l)[i];
    x.done = !x.done;
    if (!x.done) return;
    fillItem(x);
    rest = x.rest_seconds;
  });
  return { log: out, rest };
}

export function stopItemTimer(log: SessionLog, i: number, seconds: number, now: string): EditResult {
  let rest: number | null = null;
  const out = edit(log, now, (l) => {
    const x = itemsOf(l)[i];
    x.duration_seconds = seconds;
    x.done = true;
    fillItem(x);
    rest = x.rest_seconds;
  });
  return { log: out, rest };
}

/** "Undo this?" on a station: back to not started. Typed values are kept. */
export function undoItem(log: SessionLog, i: number, now: string): SessionLog {
  return edit(log, now, (l) => {
    const x = itemsOf(l)[i];
    x.done = false;
    x.duration_seconds = null;
  });
}

/** Extra HYROX session: add a station (or "Run") to log. */
export function addItem(log: SessionLog, label: string, now: string): SessionLog {
  const t = label.trim();
  const run = t.toLowerCase() === "run";
  return edit(log, now, (l) => {
    const items = itemsOf(l);
    items.push({
      round: 1, segment_index: items.length, segment_type: run ? "run" : "station",
      station: run ? null : t.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""),
      label: run ? "Run" : t, target_text: "", notes: "", rest_seconds: 0,
      ph: { weight_kg: null, reps: null, distance_meters: null },
      weight_kg: null, reps: null, distance_meters: null, duration_seconds: null, done: false,
    });
  });
}

// ---- whole log ----

/** Mark a log ("test" / "no_times"), or remove the mark (null). */
export function setMark(log: SessionLog, mark: "test" | "no_times" | null, now: string): SessionLog {
  return edit(log, now, (l) => { if (mark) l.payload.mark = mark; else delete l.payload.mark; });
}

export type LogPatch = Partial<Pick<SessionLog, "rpe" | "notes" | "flag_for_coach" | "title">> & {
  distance_km?: number | null; duration_seconds?: number | null;
};

export function patchLog(log: SessionLog, patch: LogPatch, now: string): SessionLog {
  return edit(log, now, (l) => {
    const { distance_km, duration_seconds, ...top } = patch;
    Object.assign(l, top);
    if (distance_km !== undefined) l.payload.distance_km = distance_km;
    if (duration_seconds !== undefined) l.payload.duration_seconds = duration_seconds;
  });
}

/** Whole-workout duration, from Start to Finish (computed from timestamps, so a locked phone or a
 *  backgrounded app doesn't matter). Runs are timed on the watch, not here. */
export function workoutSeconds(l: Pick<SessionLog, "started_at" | "ended_at">, nowMs = Date.now()): number | null {
  if (!l.started_at) return null;
  const end = l.ended_at ? Date.parse(l.ended_at) : nowMs;
  return Math.max(0, Math.round((end - Date.parse(l.started_at)) / 1000));
}

export const PAIN_AREAS = ["knee", "hip", "back", "shoulder", "ankle", "other"] as const;

/** "Too hard" or any pain flags the session for the coach on its own. Taking it back removes only a flag
 *  that was set automatically; one the athlete set by hand stays. */
function reflag(l: SessionLog): void {
  const need = l.payload.feel === "hard" || l.payload.pain !== undefined;
  if (need) {
    if (!l.flag_for_coach) { l.flag_for_coach = true; l.payload.auto_flag = true; }
  } else if (l.payload.auto_flag) {
    l.flag_for_coach = false;
    delete l.payload.auto_flag;
  }
}

export function setFeel(log: SessionLog, feel: Feel | undefined, now: string): SessionLog {
  return edit(log, now, (l) => {
    if (feel) l.payload.feel = feel; else delete l.payload.feel;
    reflag(l);
  });
}

/** `null` = no pain; an array (even empty) = pain, with the body areas picked so far. */
export function setPain(log: SessionLog, areas: string[] | null, now: string): SessionLog {
  return edit(log, now, (l) => {
    if (areas) l.payload.pain = areas; else delete l.payload.pain;
    reflag(l);
  });
}

export function finishLog(log: SessionLog, now: string): SessionLog {
  return edit(log, now, (l) => {
    if (l.kind === "strength") l.payload = dropSetDurations(l).log.payload;
    l.status = "done";
    l.ended_at ??= now;
    if (l.kind !== "run") l.payload.duration_seconds = workoutSeconds(l);
  });
}

export function discardLog(log: SessionLog, now: string): SessionLog {
  return edit(log, now, (l) => { l.deleted = true; });
}
