// Plan + the athlete's overrides → what Today and Plan show. A moved session sits on its new day with
// `moved_from` (its planned day); the coach's plan rows stay untouched. Pure.
import { addDays, dayLabel, parseIso } from "./dates";
import { sessionsOn } from "./plan";
import type { Kind, LogMap, OverrideMap, Plan, PlannedSession, SessionOverride, SessionRef, StrengthSession } from "./types";

const live = (o: SessionOverride | undefined): o is SessionOverride => !!o && !o.deleted;

/** The plan as the athlete sees it: each overridden session on its new date, `moved_from` = planned date. */
export function applyOverrides(plan: Plan, ov: OverrideMap): Plan {
  if (!Object.values(ov).some(live)) return plan;
  const move = <T extends PlannedSession>(list: T[]): T[] =>
    list.map((s) => {
      const o = ov[s.id];
      return live(o) && o.new_date !== s.date ? { ...s, date: o.new_date, moved_from: s.date } : s;
    }).sort((a, b) => (a.date + String(a.time_of_day ?? "")).localeCompare(b.date + String(b.time_of_day ?? "")));
  return {
    ...plan,
    weeks: plan.weeks.map((w) => ({
      ...w, workouts: move(w.workouts), strength_sessions: move(w.strength_sessions), hyrox_sessions: move(w.hyrox_sessions),
    })),
  };
}

/** Planned day of a session (its own date unless it was moved). */
export const plannedDate = (s: SessionRef): string => s.movedFrom ?? s.date;

/** "Moved from Tue 1 Dec", or null. */
export const movedLine = (s: SessionRef): string | null => (s.movedFrom ? `Moved from ${dayLabel(s.movedFrom)}` : null);

/** MOVE HERE: the override row. Moving back to the planned day keeps a row with new_date = planned date. */
export function moveOverride(s: SessionRef, date: string, now: string, note = ""): SessionOverride {
  return { planned_session_id: s.id, new_date: date, moved_at: now, note, deleted: false, updated_at: now };
}

/** Monday of the week holding `date` (training weeks run Monday–Sunday). */
export const mondayOf = (date: string): string => addDays(date, -((parseIso(date).getDay() + 6) % 7));

export interface MoveDay {
  date: string;
  label: string; // "Tue 1 Dec"
  past: boolean;
  today: boolean;
  planned: boolean; // the session's planned day
  current: boolean; // where it sits now
  sessions: { kind: Kind; title: string }[]; // what else is there
}

/** The 7 days (Mon–Sun) of the week the session sits in, for the MOVE sheet. */
export function moveDays(plan: Plan, logs: LogMap, s: SessionRef, today: string): MoveDay[] {
  const mon = mondayOf(s.date);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(mon, i);
    return {
      date, label: dayLabel(date), past: date < today, today: date === today, planned: date === plannedDate(s), current: date === s.date,
      sessions: sessionsOn(plan, logs, date).filter((x) => x.id !== s.id).map((x) => ({ kind: x.kind, title: x.title })),
    };
  });
}

const LOWER = /\b(legs?|lower|squats?|deadlifts?|glutes?|lunges?)\b/i;
const isLower = (x: SessionRef) =>
  x.kind === "strength" && (LOWER.test(x.title) ||
    ((x.planned as StrengthSession | null)?.exercises ?? []).some((e) => /\b(legs?|lower)\b/i.test(String(e.kind ?? ""))));

/** Soft warning, never a block: "Already planned that day: Easy run · 3.5 km, Legs + abs". */
export function moveWarning(plan: Plan, logs: LogMap, s: SessionRef, date: string): string | null {
  if (date === s.date) return null;
  const hits = sessionsOn(plan, logs, date).filter((x) => x.id !== s.id && (x.kind === "run" || isLower(x)));
  return hits.length ? `Already planned that day: ${hits.map((x) => x.title).join(", ")}` : null;
}

/** Last write wins per session; a pending local edit is kept. */
export function mergeOverrides(local: OverrideMap, remote: SessionOverride[], pending: Set<string>): OverrideMap {
  const out = { ...local };
  for (const r of remote) {
    const cur = out[r.planned_session_id];
    if (cur && pending.has(r.planned_session_id)) continue;
    if (!cur || Date.parse(cur.updated_at) <= Date.parse(r.updated_at.replace(/(\.\d{3})\d+/, "$1"))) out[r.planned_session_id] = r;
  }
  return out;
}
