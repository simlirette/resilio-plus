// Consistency strip (Progress): week streak, days trained this week, working sets per muscle group (lifting only).
import { addDays, parseIso, toIso } from "./dates";
import type { BankRow } from "./bank";
import type { LogMap, Plan, SessionLog } from "./types";

const NOT_A_GROUP = new Set(["other", "cardio", "full_body"]);

/** template id -> primary muscle group, from the bank (strength rows only). */
export function muscleOf(bank: BankRow[]): (id: string) => string | undefined {
  const m = new Map(bank.filter((r) => r.kind === "strength" && r.primary_muscle && !NOT_A_GROUP.has(r.primary_muscle))
    .map((r) => [r.id, r.primary_muscle as string]));
  return (id) => m.get(id);
}

/** Monday of the week holding `iso`. */
export const weekStartOf = (iso: string): string => addDays(iso, -((parseIso(iso).getDay() + 6) % 7));

const isDone = (l: SessionLog) => !l.deleted && l.status === "done";

/** A week counts when at least this share of its planned sessions is done; a week with no plan needs MIN_UNPLANNED. */
export const STREAK_SHARE = 0.6;
export const MIN_UNPLANNED = 3;

export function weekMet(done: number, planned: number): boolean {
  return planned > 0 ? done >= Math.ceil(planned * STREAK_SHARE) : done >= MIN_UNPLANNED;
}

const plannedIn = (plan: Plan | null, start: string): number => {
  const w = plan?.weeks.find((x) => x.start_date === start);
  return w ? w.workouts.length + w.strength_sessions.length + w.hyrox_sessions.length : 0;
};

/** Consecutive met weeks. The week in progress counts once it is met but never breaks the streak while it is not. */
export function weekStreak(logs: LogMap, plan: Plan | null, today: string): number {
  const done = Object.values(logs).filter(isDone);
  const per = (start: string) => done.filter((l) => l.date >= start && l.date <= addDays(start, 6)).length;
  let start = weekStartOf(today);
  let n = 0;
  if (weekMet(per(start), plannedIn(plan, start))) n++;
  for (let i = 0; i < 104; i++) {
    start = addDays(start, -7);
    if (!weekMet(per(start), plannedIn(plan, start))) break;
    n++;
  }
  return n;
}

/** Mon..Sun flags for this week: a day counts when anything was done on it (up to today). */
export function daysTrained(logs: LogMap, today: string): { count: number; days: boolean[] } {
  const start = weekStartOf(today);
  const dates = new Set(Object.values(logs).filter(isDone).map((l) => l.date));
  const days = Array.from({ length: 7 }, (_, i) => { const d = addDays(start, i); return d <= today && dates.has(d); });
  return { count: days.filter(Boolean).length, days };
}

export interface MuscleRow { group: string; now: number; prev: number }

/** Working sets (done, not warm-up) per primary muscle group: this week vs last. Lifting sessions only; an exercise
 *  with no known muscle group is left out (never guessed). */
export function setsByMuscle(logs: LogMap, today: string, muscle: (id: string) => string | undefined): MuscleRow[] {
  const thisW = weekStartOf(today), lastW = addDays(thisW, -7);
  const acc = new Map<string, { now: number; prev: number }>();
  for (const l of Object.values(logs)) {
    if (!isDone(l) || l.kind !== "strength") continue;
    const slot = l.date >= thisW && l.date <= addDays(thisW, 6) ? "now" : l.date >= lastW && l.date < thisW ? "prev" : null;
    if (!slot) continue;
    for (const e of l.payload.exercises ?? []) {
      const g = e.template_id ? muscle(e.template_id) : undefined;
      if (!g) continue;
      const n = e.sets.filter((s) => s.done && s.type !== "warmup").length;
      if (!n) continue;
      const cur = acc.get(g) ?? { now: 0, prev: 0 };
      cur[slot] += n;
      acc.set(g, cur);
    }
  }
  return [...acc].map(([group, v]) => ({ group, ...v })).sort((a, b) => b.now - a.now || b.prev - a.prev || a.group.localeCompare(b.group));
}

export const groupLabel = (g: string): string => g.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
export { toIso };
