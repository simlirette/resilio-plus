// Plan → sessions, statuses and target text. Pure; ported from apps/hyrox-v0.
import { addDays, cap, fmtS, parseIso } from "./dates";
import type {
  HyroxPrep, HyroxSegment, HyroxSession, Kind, LogMap, Phase, Plan, PlannedExercise, PlannedSession, PlanWeek,
  RunWorkout, SessionRef, StrengthSession,
} from "./types";

export const logIdFor = (plannedId: string) => `log_${plannedId}`;

export const runTitle = (r: RunWorkout): string => {
  const t = cap(r.workout_type);
  return `${/run$/i.test(t) ? t : `${t} run`} · ${r.distance_km} km`;
};

export type DisplayStatus = "done" | "missed" | "in_progress" | "planned" | "unlogged";

const movedFrom = (x: PlannedSession): string | null => (typeof x.moved_from === "string" ? x.moved_from : null);

export function sessionsOn(plan: Plan, logs: LogMap, date: string): SessionRef[] {
  const out: SessionRef[] = [];
  for (const w of plan.weeks) {
    for (const r of w.workouts) if (r.date === date)
      out.push({ id: r.id, date, kind: "run", title: runTitle(r), time: null, planned: r, logId: logIdFor(r.id), movedFrom: movedFrom(r) });
    for (const s of w.strength_sessions) if (s.date === date)
      out.push({ id: s.id, date, kind: "strength", title: s.title, time: s.time_of_day ?? null, planned: s, logId: logIdFor(s.id), movedFrom: movedFrom(s) });
    for (const h of w.hyrox_sessions) if (h.date === date)
      out.push({ id: h.id, date, kind: "hyrox", title: h.title, time: h.time_of_day ?? null, planned: h, logId: logIdFor(h.id), movedFrom: movedFrom(h) });
  }
  for (const l of Object.values(logs)) {
    if (l.date === date && (l.source === "app" || l.source === "strava") && !l.planned_session_id && !l.deleted)
      out.push({ id: l.id, date, kind: l.kind, title: l.title, time: null, planned: null, logId: l.id, byYou: l.status === "planned" });
  }
  return out;
}

export function statusOf(ref: SessionRef, logs: LogMap, today: string): DisplayStatus {
  const l = logs[ref.logId];
  if (l && !l.deleted) return l.status;
  return ref.date < today ? "unlogged" : "planned";
}

export const STATUS_LABEL: Record<DisplayStatus, string> = {
  done: "Done", missed: "Missed", in_progress: "In progress", planned: "Planned", unlogged: "Not logged",
};
export const STATUS_CLASS: Partial<Record<DisplayStatus, string>> = { done: "done", missed: "missed", in_progress: "prog" };

export const weekIndexOf = (plan: Plan, date: string) =>
  plan.weeks.findIndex((w) => date >= w.start_date && date <= w.end_date);

export const currentPhase = (plan: Plan, date: string): Phase =>
  plan.phases.find((p) => date >= p.start_date && date <= p.end_date) ??
  (date > (plan.phases.at(-1)?.end_date ?? "") ? plan.phases.at(-1)! : plan.phases[0]);

export function findPlanned(plan: Plan, id: string): PlannedSession | null {
  for (const w of plan.weeks)
    for (const x of [...w.workouts, ...w.strength_sessions, ...w.hyrox_sessions]) if (x.id === id) return x;
  return null;
}

export function weekSessions(w: PlanWeek): PlannedSession[] {
  return [...w.workouts, ...w.strength_sessions, ...w.hyrox_sessions];
}

export interface PlanNotice { title: string; text: string }

/** Says on Today that the coach's Sunday run left a week empty (blocked, or the PC was off), or that the plan is over.
 *  The run starts Sunday 07:30, so next week is judged from Sunday noon. */
/** `sessionToday`: "This week isn't planned yet" is hidden when today has at least one session. */
export function planNotice(plan: Plan, today: string, hour: number, sessionToday = false): PlanNotice | null {
  const end = plan.weeks.at(-1)?.end_date;
  if (!end) return null;
  const ahead = parseIso(today).getDay() === 0 && hour >= 12;
  const day = ahead ? addDays(today, 1) : today;
  if (day > end)
    return { title: today > end ? "Your plan has ended" : "Your plan ends today", text: "Ask your coach on the PC for the next one." };
  const w = plan.weeks[weekIndexOf(plan, day)];
  if (!w || weekSessions(w).length || (!ahead && sessionToday)) return null;
  return { title: `${ahead ? "Next" : "This"} week isn't planned yet`, text: "Open your coach on the PC to plan it." };
}

export function weekProgress(w: PlanWeek, logs: LogMap) {
  const all = weekSessions(w);
  const done = all.filter((x) => {
    const l = logs[logIdFor(x.id)];
    return l && !l.deleted && l.status === "done";
  }).length;
  return { planned: all.length, done };
}

export function exerciseTarget(t: PlannedExercise | null | undefined): string {
  if (!t) return "";
  const parts: string[] = [];
  let a = `${t.sets ?? ""}×`;
  a += t.duration_seconds ? fmtS(t.duration_seconds) : t.rep_range ? `${t.rep_range[0]}–${t.rep_range[1]}` : "";
  if (t.load_kg) a += ` @ ${t.load_kg} kg`;
  parts.push(a);
  if (t.warmup_sets) parts.push(`+${t.warmup_sets} warm-up`);
  if (t.target_rir != null) parts.push(`RIR ${t.target_rir}`);
  if (t.rest_seconds) parts.push(`rest ${fmtS(t.rest_seconds)}`);
  return parts.join(" · ");
}

/** "10:00 · easy", "500 m", "10 reps · RPE 3". */
export function prepTarget(p: HyroxPrep): string {
  return [p.distance_m ? `${p.distance_m} m` : "", p.reps ? `${p.reps} reps` : "",
    p.duration_seconds ? fmtS(p.duration_seconds) : "", p.intensity ?? ""].filter(Boolean).join(" · ");
}

export function segmentTarget(g: HyroxSegment): string {
  const p: string[] = [];
  if (g.distance_m) p.push(`${g.distance_m} m`);
  if (g.reps) p.push(`${g.reps} reps`);
  if (g.duration_seconds) p.push(fmtS(g.duration_seconds));
  if (g.load_kg) p.push(`@ ${g.load_kg} kg`);
  if (g.pace_s_per_km) p.push(`${fmtS(g.pace_s_per_km)}/km`);
  if (g.split_s_per_500m) p.push(`${fmtS(g.split_s_per_500m)}/500m`);
  if (g.damper) p.push(`damper ${g.damper}`);
  return p.join(" ");
}

export function sessionSubtitle(ref: SessionRef): string {
  const p = ref.planned;
  if (!p) return ref.kind === "strength" ? "Extra session" : ref.kind === "run" ? "Not in the plan" : "";
  if (ref.kind === "run") {
    const r = p as RunWorkout;
    return [r.pace_range ? `${r.pace_range}/km` : "", r.target_rpe ? `RPE ${r.target_rpe}` : "",
      r.duration_minutes ? `~${r.duration_minutes} min` : ""].filter(Boolean).join(" · ");
  }
  if (ref.kind === "strength") {
    const s = p as StrengthSession;
    return `${s.exercises.length} exercises${s.duration_minutes ? ` · ~${s.duration_minutes} min` : ""}`;
  }
  const h = p as HyroxSession;
  return `${h.rounds ?? 1} rounds · ${h.segments.length} stations${h.duration_minutes ? ` · ~${h.duration_minutes} min` : ""}`;
}

// ---- Supabase rows → Plan ----

export interface PlanMetaRow { plan_id: string; goal: Plan["goal"]; phases: Phase[] }
export interface PlanWeekRow {
  plan_id: string; week_number: number; phase: string; start_date: string; end_date: string;
  target_volume_km: number | null; is_recovery_week: boolean | null; notes: string | null;
}
export interface PlanSessionRow { id: string; plan_id: string; week_number: number; kind: Kind; payload: PlannedSession }

export function assemblePlan(meta: PlanMetaRow, weeks: PlanWeekRow[], sessions: PlanSessionRow[]): Plan {
  const ws: PlanWeek[] = weeks
    .filter((w) => w.plan_id === meta.plan_id)
    .sort((a, b) => a.week_number - b.week_number)
    .map((w) => ({
      week_number: w.week_number, phase: w.phase, start_date: w.start_date, end_date: w.end_date,
      target_volume_km: w.target_volume_km, is_recovery_week: !!w.is_recovery_week, notes: w.notes,
      workouts: [], strength_sessions: [], hyrox_sessions: [],
    }));
  const byNum = new Map(ws.map((w) => [w.week_number, w]));
  const order = (a: PlannedSession, b: PlannedSession) =>
    (a.date + String(a.time_of_day ?? "")).localeCompare(b.date + String(b.time_of_day ?? ""));
  for (const s of sessions) {
    if (s.plan_id !== meta.plan_id) continue;
    const w = byNum.get(s.week_number);
    if (!w) continue;
    const payload = { ...s.payload, id: s.id };
    if (s.kind === "run") w.workouts.push(payload as RunWorkout);
    else if (s.kind === "strength") w.strength_sessions.push(payload as StrengthSession);
    else w.hyrox_sessions.push(payload as HyroxSession);
  }
  for (const w of ws) { w.workouts.sort(order); w.strength_sessions.sort(order); w.hyrox_sessions.sort(order); }
  return { plan_id: meta.plan_id, goal: meta.goal, phases: meta.phases, weeks: ws };
}
