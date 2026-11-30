// Pure mappers for the one-off seed: plan export → plan rows, Hevy workout → log, v0 log → log.
import { parseDuration, roundKg, toIso } from "../src/lib/dates";
import { inferSection, workoutSeconds } from "../src/lib/logs";
import { findPlanned, runTitle } from "../src/lib/plan";
import type {
  HyroxItem, HyroxSession, Kind, LogExercise, LogSet, LogStatus, Plan, PlannedExercise, PlannedSession, SessionLog, StrengthSession,
} from "../src/lib/types";

// ---- plan ----

export interface SessionRow {
  athlete_id: string; id: string; plan_id: string; week_number: number; date: string; kind: Kind;
  title: string; time_of_day: string | null; payload: PlannedSession; updated_at: string;
}

export function planRows(plan: Plan, athleteId: string, now: string) {
  const meta = { athlete_id: athleteId, plan_id: plan.plan_id, goal: plan.goal, phases: plan.phases, updated_at: now };
  const weeks = plan.weeks.map((w) => ({
    athlete_id: athleteId, plan_id: plan.plan_id, week_number: w.week_number, start_date: w.start_date, end_date: w.end_date,
    phase: w.phase, target_volume_km: w.target_volume_km ?? null, is_recovery_week: !!w.is_recovery_week, notes: w.notes ?? null,
    updated_at: now,
  }));
  const sessions: SessionRow[] = [];
  for (const w of plan.weeks) {
    const base = { athlete_id: athleteId, plan_id: plan.plan_id, week_number: w.week_number, updated_at: now };
    for (const r of w.workouts ?? [])
      sessions.push({ ...base, id: r.id, date: r.date, kind: "run", title: runTitle(r), time_of_day: null, payload: r });
    for (const s of w.strength_sessions ?? [])
      sessions.push({ ...base, id: s.id, date: s.date, kind: "strength", title: s.title, time_of_day: s.time_of_day ?? null, payload: s });
    (w.hyrox_sessions ?? []).forEach((h, i) =>
      sessions.push({ ...base, id: h.id || `h_${h.date}_${i}`, date: h.date, kind: "hyrox", title: h.title, time_of_day: h.time_of_day ?? null, payload: h }));
  }
  return { meta, weeks, sessions };
}

// ---- Hevy ----

export interface HevySet {
  index?: number; type: string; weight_kg: number | null; reps: number | null;
  distance_meters: number | null; duration_seconds: number | null; rpe?: number | null;
}
export interface HevyWorkout {
  id: string; title: string; description?: string | null; start_time: string; end_time: string;
  updated_at?: string | null; created_at?: string | null;
  exercises: { index?: number; title: string; exercise_template_id: string; notes?: string | null; sets: HevySet[] }[];
}

export function hevyToLog(w: HevyWorkout): SessionLog {
  return {
    id: `hevy_${w.id}`, planned_session_id: null, date: toIso(new Date(w.start_time)), kind: "strength", title: w.title,
    status: "done", started_at: w.start_time, ended_at: w.end_time, rpe: null, notes: w.description ?? "",
    flag_for_coach: false, source: "hevy", deleted: false, updated_at: w.updated_at ?? w.end_time,
    payload: {
      exercises: w.exercises.map((e) => ({
        template_id: e.exercise_template_id, title: e.title, notes: e.notes ?? null,
        sets: e.sets.map((s) => ({
          type: s.type, weight_kg: s.weight_kg, reps: s.reps, duration_seconds: s.duration_seconds,
          distance_meters: s.distance_meters, done: true,
        })),
      })),
    },
  };
}

// ---- v0 prototype logs (apps/hyrox-v0 "Copy all logs") ----

type Val = string | number | null | undefined;
export interface V0Log {
  id: string; date: string; kind: Kind; title: string; status?: LogStatus; started_at?: string | null; ended_at?: string | null;
  rpe?: number | null; notes?: string; flag_for_coach?: boolean; extra?: boolean; updated_at?: number; _draft?: boolean;
  exercises?: { template_id: string | null; title: string; target?: unknown; added?: boolean; sets: {
    type: string; ph_kg?: Val; ph_reps?: Val; ph_dur?: Val; kg?: Val; reps?: Val; dur?: Val; done?: boolean }[] }[];
  items?: { round: number; seg: number; label: string; target?: string; notes?: string; rest?: number; ph_kg?: Val; ph_reps?: Val;
    ph_dist?: Val; kg?: Val; reps?: Val; dist?: Val; time_s?: number | null; done?: boolean }[];
  actual_km?: Val; actual_time?: string;
}

const num = (v: Val): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

/** v0 set → log set, with the athlete's rules (2026-11-30 review): an empty kg / reps on a done set
 *  means "did what was planned"; kg are rounded to 0.5 when they are the unrounded Hevy placeholder
 *  (v0 copied it on stop); a stopwatch under 3 s is an accidental tap and is dropped. */
function v0Set(s: NonNullable<V0Log["exercises"]>[number]["sets"][number]): LogSet {
  const phKgRaw = num(s.ph_kg);
  const ph = { weight_kg: roundKg(phKgRaw), reps: num(s.ph_reps), duration_seconds: num(s.ph_dur) };
  const kgRaw = num(s.kg);
  let weight = kgRaw != null && phKgRaw != null && kgRaw === phKgRaw ? roundKg(kgRaw) : kgRaw;
  let reps = num(s.reps);
  let dur = num(s.dur);
  if (dur != null && dur < 3) dur = null;
  if (s.done) {
    weight ??= ph.weight_kg;
    reps ??= ph.reps;
  }
  return { type: s.type, weight_kg: weight, reps, duration_seconds: dur, distance_meters: null, done: !!s.done, ph };
}

export function v0ToLog(v: V0Log, plan: Plan): SessionLog | null {
  if (v._draft || !v.status) return null;
  const extra = !!v.extra || v.id.startsWith("x_");
  const log: SessionLog = {
    id: extra ? v.id : `log_${v.id}`, planned_session_id: extra ? null : v.id, date: v.date, kind: v.kind, title: v.title,
    status: v.status, started_at: v.started_at ?? null, ended_at: v.ended_at ?? null, rpe: v.rpe ?? null, notes: v.notes ?? "",
    flag_for_coach: !!v.flag_for_coach, source: "app", deleted: false,
    updated_at: new Date(v.updated_at ?? Date.now()).toISOString(), payload: {},
  };
  if (v.status === "missed") return log;
  if (v.exercises) {
    const planned = (findPlanned(plan, v.id) as StrengthSession | null)?.exercises ?? [];
    log.payload.exercises = v.exercises.map((e): LogExercise => {
      const target = (e.target as PlannedExercise | null | undefined) ?? null;
      const pe = planned.find((p) => p.exercise_template_id === e.template_id);
      return {
        template_id: e.template_id, title: e.title, ...(e.added ? { added: true } : {}),
        section: inferSection({ kind: pe?.kind, notes: pe?.notes ?? target?.notes, section: pe?.section }),
        target, sets: e.sets.map(v0Set),
      };
    });
    log.payload.duration_seconds = workoutSeconds(log);
  }
  if (v.items) {
    const segs = (findPlanned(plan, v.id) as HyroxSession | null)?.segments ?? [];
    log.payload.items = v.items.map((x): HyroxItem => {
      const seg = segs[x.seg];
      return {
        round: x.round, segment_index: x.seg, segment_type: seg?.segment_type ?? (x.label === "Run" ? "run" : "station"),
        station: seg?.station ?? null, label: x.label, target_text: x.target ?? "", notes: x.notes ?? "", rest_seconds: x.rest ?? 0,
        ph: { weight_kg: num(x.ph_kg), reps: num(x.ph_reps), distance_meters: num(x.ph_dist) },
        weight_kg: num(x.kg), reps: num(x.reps), distance_meters: num(x.dist), duration_seconds: x.time_s ?? null, done: !!x.done,
      };
    });
  }
  if (v.kind === "run") log.payload = { distance_km: num(v.actual_km), duration_seconds: parseDuration(v.actual_time ?? "") };
  return log;
}
