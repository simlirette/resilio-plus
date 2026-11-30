// Session log model: create a log from a planned session and apply edits.
// Every function is pure and returns a new log with `updated_at = now` (last-write-wins key).
import { cap, roundKg } from "./dates";
import { segmentTarget } from "./plan";
import type {
  HyroxItem, HyroxSession, LastIndex, LogExercise, LogSet, SessionLog, SessionRef, StrengthSession,
} from "./types";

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
    return { template_id: e.exercise_template_id, title: e.title, target: { ...e }, sets };
  });
}

function hyroxItems(h: HyroxSession): HyroxItem[] {
  const items: HyroxItem[] = [];
  for (let r = 1; r <= (h.rounds || 1); r++)
    h.segments.forEach((g, j) => items.push({
      round: r, segment_index: j, segment_type: g.segment_type, station: g.station ?? null,
      label: g.segment_type === "run" ? "Run" : cap(g.station), target_text: segmentTarget(g),
      notes: g.notes ?? "", rest_seconds: g.rest_after_seconds ?? 0,
      ph: { weight_kg: g.load_kg ?? null, reps: g.reps ?? null, distance_meters: g.distance_m ?? null },
      weight_kg: null, reps: null, distance_meters: null, duration_seconds: null, done: false,
    }));
  return items;
}

export function newPlannedLog(ref: SessionRef, last: LastIndex, now: string): SessionLog {
  const l = skeleton(ref, now);
  if (ref.kind === "strength") l.payload = { exercises: ref.planned ? strengthExercises(ref.planned as StrengthSession, last) : [] };
  else if (ref.kind === "hyrox") l.payload = { items: ref.planned ? hyroxItems(ref.planned as HyroxSession) : [] };
  else l.payload = { distance_km: null, duration_seconds: null };
  return l;
}

export function newExtraLog(date: string, id: string, now: string): SessionLog {
  return newPlannedLog({ id, date, kind: "strength", title: "Extra session", time: null, planned: null, logId: id }, {}, now);
}

export function markMissed(ref: SessionRef, existing: SessionLog | null, reason: string | null, now: string): SessionLog {
  const base = existing ?? skeleton(ref, now);
  return {
    ...base, status: "missed", flag_for_coach: true, notes: reason || existing?.notes || "",
    started_at: null, ended_at: now, payload: {}, deleted: false, updated_at: now,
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

export function toggleSet(log: SessionLog, ei: number, si: number, now: string): EditResult {
  let rest: number | null = null;
  const out = edit(log, now, (l) => {
    const e = exOf(l)[ei], x = e.sets[si];
    x.done = !x.done;
    if (!x.done) return;
    x.weight_kg ??= x.ph?.weight_kg ?? null;
    x.reps ??= x.ph?.reps ?? null;
    if (x.duration_seconds == null && x.ph?.duration_seconds && x.reps == null) x.duration_seconds = x.ph.duration_seconds;
    rest = e.target?.rest_seconds || DEFAULT_REST;
  });
  return { log: out, rest };
}

export function stopSetTimer(log: SessionLog, ei: number, si: number, seconds: number, now: string): EditResult {
  let rest: number | null = null;
  const out = edit(log, now, (l) => {
    const e = exOf(l)[ei], x = e.sets[si];
    x.duration_seconds = seconds;
    x.done = true;
    x.weight_kg ??= x.ph?.weight_kg ?? null;
    rest = e.target?.rest_seconds || DEFAULT_REST;
  });
  return { log: out, rest };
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

export function addExercise(log: SessionLog, title: string, last: LastIndex, now: string): SessionLog {
  const t = title.trim();
  const hit = Object.entries(last).find(([, v]) => v.title.toLowerCase() === t.toLowerCase());
  const lw = hit?.[1].sets[0];
  const ph: Ph = { weight_kg: roundKg(lw?.weight_kg), reps: lw?.reps ?? null, duration_seconds: null };
  return edit(log, now, (l) => {
    exOf(l).push({
      template_id: hit?.[0] ?? null, title: hit?.[1].title ?? t, added: true, target: null,
      sets: [emptySet("normal", { ...ph }), emptySet("normal", { ...ph })],
    });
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

// ---- whole log ----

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

export function finishLog(log: SessionLog, now: string): SessionLog {
  return edit(log, now, (l) => { l.status = "done"; l.ended_at ??= now; });
}

export function discardLog(log: SessionLog, now: string): SessionLog {
  return edit(log, now, (l) => { l.deleted = true; });
}
