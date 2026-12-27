// What Today (02) and Plan (03) show: race header, block strip, week and month summaries, list rows and
// the session detail page. Pure; built from the plan and the logs only (missing data → null / "—").
import { addDays, cap, dayLabel, daysBetween, fmtS, monShort, parseIso, shortDate, toIso } from "./dates";
import { inferSection } from "./logs";
import { itemPlanTarget, planTarget } from "./workout";
import { prepTarget, currentPhase, sessionsOn, weekProgress } from "./plan";
import type { HyroxPrep,
  HyroxSession, Kind, LogMap, Plan, PlannedExercise, PlanWeek, RunWorkout, SessionLog, SessionRef, StrengthSession,
} from "./types";

const dash = (s: string | null | undefined) => (s ? s.replace(/-/g, "–") : "");
const kg = (v: number) => String(Math.round(v * 2) / 2);

// ---- one-line texts ----

/** "2 × 6–8 @ 25 kg", "2 × 5–6 · BW", "4:00". */
export function plannedTarget(e: PlannedExercise): string {
  const n = e.sets || 1;
  if (e.duration_seconds) return n === 1 ? fmtS(e.duration_seconds) : `${n} × ${fmtS(e.duration_seconds)}`;
  const reps = e.rep_range ? (e.rep_range[0] === e.rep_range[1] ? `${e.rep_range[0]}` : `${e.rep_range[0]}–${e.rep_range[1]}`) : "";
  const head = reps ? `${n} × ${reps}` : `${n} set${n === 1 ? "" : "s"}`;
  return e.load_kg ? `${head} @ ${kg(e.load_kg)} kg` : `${head} · BW`;
}

const stationTarget = (g: HyroxSession["segments"][number]) =>
  [g.distance_m ? `${g.distance_m} m` : "", g.reps ? `${g.reps} reps` : "", g.duration_seconds ? fmtS(g.duration_seconds) : "",
    g.load_kg ? `@ ${kg(g.load_kg)} kg` : "", g.pace_s_per_km ? `${fmtS(g.pace_s_per_km)} /km` : ""].filter(Boolean).join(" ");
const stationName = (g: HyroxSession["segments"][number]) => (g.segment_type === "run" ? "Run" : cap(g.station));

/** Plan list meta: "17:00 · 9 exercises", "6:50–7:20 /km · RPE 3", "17:00 · 2 rounds · 4 stations". */
export function sessionMeta(s: SessionRef): string {
  const p = s.planned;
  const time = s.time ? [s.time] : [];
  if (!p && s.byYou) return [...time, "Planned by you"].join(" · ");
  if (!p) return [...time, s.kind === "run" ? "Not in the plan" : "Extra session"].join(" · ");
  if (s.kind === "run") {
    const r = p as RunWorkout;
    return [r.pace_range ? `${dash(r.pace_range)} /km` : "", r.target_rpe ? `RPE ${r.target_rpe}` : ""].filter(Boolean).join(" · ");
  }
  if (s.kind === "strength") return [...time, `${(p as StrengthSession).exercises.length} exercises`].join(" · ");
  const h = p as HyroxSession;
  return [...time, `${h.rounds ?? 1} rounds`, `${h.segments.length} stations`].join(" · ");
}

/** What a logged session shows on the right of its row: "82 min", "3.6 km", "Missed", "In progress". */
export function sessionResult(s: SessionRef, logs: LogMap): string | null {
  const l = logs[s.logId];
  if (!l || l.deleted) return null;
  if (l.status === "planned") return null;
  if (l.status === "missed") return "Missed";
  if (l.status === "in_progress") return "In progress";
  if (s.kind === "run") return l.payload.distance_km != null ? `${l.payload.distance_km} km` : "Done";
  return l.payload.duration_seconds ? `${Math.round(l.payload.duration_seconds / 60)} min` : "Done";
}

/** Runs first (done before the gym), then by time of day. */
export const sortDay = (list: SessionRef[]): SessionRef[] =>
  [...list].sort((a, b) => (a.kind === "run" ? "0" : a.time ?? "9").localeCompare(b.kind === "run" ? "0" : b.time ?? "9"));

export const isKey = (s: SessionRef): boolean => !!(s.planned?.key_session || s.planned?.key_workout);

// ---- Today ----

export interface RaceHeader {
  name: string; date: string; days: number | null; block: string; until: string; pct: number; racePace: string | null;
  /** False when the plan has no race goal: no countdown, no race run pace. */
  hasRace: boolean;
}

/** Weeks that exist in the plan (rows the coach pushed); the phase totals only when there are no rows. */
const totalWeeks = (plan: Plan) => plan.weeks.length || plan.phases.reduce((a, p) => a + (p.weeks || 0), 0);

/** A race goal has a date and is not general fitness. */
export const hasRaceGoal = (plan: Plan): boolean => !!plan.goal?.target_date && plan.goal.type !== "general_fitness";
const planStart = (plan: Plan) => plan.phases[0]?.start_date ?? plan.weeks[0]?.start_date;

/** Week number of a date in the whole block (1-based, clamped). */
export function blockWeek(plan: Plan, date: string): number {
  const start = planStart(plan);
  if (!start) return 1;
  return Math.min(totalWeeks(plan), Math.max(1, Math.floor(daysBetween(start, date) / 7) + 1));
}

export function raceHeader(plan: Plan, today: string): RaceHeader {
  const g = plan.goal;
  const ph = currentPhase(plan, today);
  const n = blockWeek(plan, today), total = totalWeeks(plan);
  if (!hasRaceGoal(plan)) {
    return {
      name: `${ph.phase.toUpperCase()} BLOCK`, date: `WEEK ${n} OF ${total} · ENDS ${shortDate(ph.end_date).toUpperCase()}`, days: null,
      block: `WEEK ${n} OF ${total}`, until: `${Math.max(0, total - n)} week${total - n === 1 ? "" : "s"} left`, pct: Math.round((n / total) * 100),
      racePace: null, hasRace: false,
    };
  }
  const td = parseIso(g.target_date);
  const date = `${td.getDate()} ${monShort(td)} ${td.getFullYear()}`.toUpperCase();
  const pace = typeof g.race_run_pace === "string" && g.race_run_pace ? g.race_run_pace : null;
  return {
    name: (typeof g.name === "string" && g.name ? g.name : "HYROX").toUpperCase(),
    date: `${date}${g.target_time ? ` · TARGET ${g.target_time}` : ""}`,
    days: Math.max(0, daysBetween(today, g.target_date)),
    block: `${ph.phase.toUpperCase()} · WEEK ${n} OF ${total}`,
    until: `until ${shortDate(ph.end_date)}`,
    pct: Math.round((n / total) * 100),
    racePace: pace,
    hasRace: true,
  };
}

export interface PreviewRow { name: string; target: string }

/** Today card: the first 3 workout exercises; "+ N more · warm-up air bike". */
export function todayPreview(s: StrengthSession): { rows: PreviewRow[]; more: string } {
  const warm = s.exercises.filter((e) => inferSection(e) === "warmup");
  const rest = s.exercises.filter((e) => inferSection(e) !== "warmup");
  const rows = rest.slice(0, 3).map((e) => ({ name: e.title, target: plannedTarget(e) }));
  const more = [rest.length > 3 ? `+ ${rest.length - 3} more` : "", warm.length ? `warm-up ${warm.map((e) => e.title.toLowerCase()).join(", ")}` : ""];
  return { rows, more: more.filter(Boolean).join(" · ") };
}

export function hyroxPreview(h: HyroxSession): { rows: PreviewRow[]; more: string } {
  const rows = h.segments.slice(0, 3).map((g) => ({ name: stationName(g), target: stationTarget(g) }));
  const more = [h.segments.length > 3 ? `+ ${h.segments.length - 3} more` : "", `${h.rounds ?? 1} round${(h.rounds ?? 1) > 1 ? "s" : ""}`];
  return { rows, more: more.filter(Boolean).join(" · ") };
}

/** Today card of a session planned by the athlete: the first 3 exercises (or round-1 stations) with the targets
 *  typed, else the placeholders. "2 × 10 @ 24 kg", "6 kg · 100 reps"; "+ N more", "3 rounds". */
export function selfPreview(l: SessionLog): { rows: PreviewRow[]; more: string } {
  if (l.kind === "hyrox") {
    const items = (l.payload.items ?? []).filter((x) => !x.section && x.round === 1 && (x.set ?? 1) === 1); // one row per exercise
    const rounds = Math.max(1, ...(l.payload.items ?? []).map((x) => x.round));
    const rows = items.slice(0, 3).map((x) => ({ name: x.label, target: itemPlanTarget(x) }));
    return { rows, more: [items.length > 3 ? `+ ${items.length - 3} more` : "", rounds > 1 ? `${rounds} rounds` : ""].filter(Boolean).join(" · ") };
  }
  const ex = l.payload.exercises ?? [];
  return { rows: ex.slice(0, 3).map((e) => ({ name: e.title, target: planTarget(e) })), more: ex.length > 3 ? `+ ${ex.length - 3} more` : "" };
}

export function runPreview(r: RunWorkout): PreviewRow[] {
  return [
    r.pace_range ? { name: "Pace", target: `${dash(r.pace_range)} /km` } : null,
    r.hr_range_low && r.hr_range_high ? { name: "Heart rate", target: `${r.hr_range_low}–${r.hr_range_high}` } : null,
    r.target_rpe ? { name: "Effort", target: `RPE ${r.target_rpe}` } : null,
  ].filter((x): x is PreviewRow => !!x);
}

/** Today card header right: "Lifting · 17:00 · ~60 min". */
export function cardMeta(s: SessionRef): string {
  const kind = s.kind === "strength" ? "Lifting" : s.kind === "hyrox" ? "HYROX" : "Run";
  const min = s.planned?.duration_minutes;
  return [kind, s.time ?? "", min ? `~${min} min` : ""].filter(Boolean).join(" · ");
}

/** Tomorrow row: "Easy run 3.5 km · Push 18:00". */
export const tomorrowText = (list: SessionRef[]): string =>
  sortDay(list).map((s) => `${s.title.replace(" · ", " ")}${s.time ? ` ${s.time}` : ""}`).join(" · ");

// ---- weeks ----

/** Run km of a week: logged runs (null when none: no data yet, not zero) / the week's target. */
export function runKm(w: PlanWeek, logs: LogMap): { actual: number | null; planned: number | null } {
  const runs = Object.values(logs).filter((l) => !l.deleted && l.kind === "run" && l.status === "done"
    && l.date >= w.start_date && l.date <= w.end_date && l.payload.distance_km != null);
  const actual = runs.length ? Math.round(runs.reduce((a, l) => a + (l.payload.distance_km ?? 0), 0) * 10) / 10 : null;
  const planned = w.target_volume_km ?? (w.workouts.length ? w.workouts.reduce((a, r) => a + (r.distance_km || 0), 0) : null);
  return { actual, planned };
}

export function weekSummary(plan: Plan, i: number, logs: LogMap) {
  const w = plan.weeks[i];
  const { done, planned } = weekProgress(w, logs);
  const km = runKm(w, logs);
  const range = `${shortDate(w.start_date)} – ${shortDate(w.end_date)}`;
  const mine = Object.values(logs).filter((l) => !l.deleted && l.status === "planned" && !l.planned_session_id
    && l.date >= w.start_date && l.date <= w.end_date).length;
  return {
    title: `WEEK ${w.week_number} · ${w.phase.toUpperCase()}`, range, done, planned,
    km: km.planned != null ? `${km.actual ?? "—"} / ${km.planned} km` : `${km.actual ?? "—"} km`,
    generated: planned > 0,
    /** Sessions the athlete planned ahead in this week; the week's days show when the coach or the athlete planned any. */
    mine, shown: planned > 0 || mine > 0,
  };
}

/** Last week the coach has generated (has sessions); 0 when none. */
export const generatedThrough = (plan: Plan): number =>
  plan.weeks.reduce((a, w) => (w.workouts.length + w.strength_sessions.length + w.hyrox_sessions.length ? Math.max(a, w.week_number) : a), 0);

const PHASE_H: Record<string, number> = { base: 14, build: 18, peak: 22, taper: 12 };

/** 20-week strip: one bar per week (height by phase), current week tall + yellow, its phase lighter. */
export function blockStrip(plan: Plan, date: string) {
  const cur = blockWeek(plan, date);
  const curPhase = currentPhase(plan, date);
  const bars: { h: number; state: "current" | "phase" | "other" }[] = [];
  let n = 0;
  const phases = plan.phases
    .map((p) => ({ p, weeks: Math.min(p.weeks, plan.weeks.filter((w) => w.phase === p.phase).length) }))
    .filter((x) => x.weeks > 0);
  for (const { p, weeks } of phases)
    for (let i = 0; i < weeks; i++) {
      n++;
      bars.push({ h: n === cur ? 28 : PHASE_H[p.phase] ?? 16, state: n === cur ? "current" : p === curPhase ? "phase" : "other" });
    }
  return { bars, labels: phases.map(({ p, weeks }) => ({ label: p.phase.toUpperCase(), weeks, current: p === curPhase })) };
}

// ---- month ----

const sessionsFor = (plan: Plan, logs: LogMap) => (date: string) => sessionsOn(plan, logs, date);

export interface MonthCell { date: string; num: number; inMonth: boolean; kinds: Kind[]; allDone: boolean }

/** Monday-first grid covering the month ("2026-12"). */
export function monthCells(plan: Plan, logs: LogMap, month: string, on = sessionsFor(plan, logs)): MonthCell[] {
  const first = `${month}-01`;
  const start = addDays(first, -((parseIso(first).getDay() + 6) % 7));
  const d = parseIso(first);
  const last = toIso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  const end = addDays(last, (7 - ((parseIso(last).getDay() + 6) % 7 + 1)) % 7);
  const cells: MonthCell[] = [];
  for (let x = start; x <= end; x = addDays(x, 1)) {
    const list = on(x);
    cells.push({
      date: x, num: parseIso(x).getDate(), inMonth: x.startsWith(month), kinds: sortDay(list).map((s) => s.kind),
      allDone: list.length > 0 && list.every((s) => logs[s.logId]?.status === "done" && !logs[s.logId]?.deleted),
    });
  }
  return cells;
}


export const monthTitle = (month: string): string =>
  parseIso(`${month}-01`).toLocaleDateString("en-GB", { month: "long", year: "numeric" }).toUpperCase();

export const shiftMonth = (month: string, n: number): string => {
  const d = parseIso(`${month}-01`);
  return toIso(new Date(d.getFullYear(), d.getMonth() + n, 1)).slice(0, 7);
};

/** "MON 30 NOV". */
export const dayTitle = (date: string): string => dayLabel(date).toUpperCase();

// ---- session detail ----

export interface DetailItem { name: string; target: string; sub: string }
export interface Detail {
  kindLabel: string; when: string; title: string; stats: { v: string; k: string }[]; notes: string;
  listTitle: string; items: DetailItem[];
  /** HYROX warm-up / cool-down lists around the rounds (empty when the coach wrote none). */
  before?: { title: string; items: DetailItem[] };
  after?: { title: string; items: DetailItem[] };
}

const prepDetail = (list: HyroxPrep[] | null | undefined): DetailItem[] =>
  (list ?? []).map((p) => ({ name: p.title, target: prepTarget(p), sub: p.notes ?? "" }));

export function detailModel(s: SessionRef): Detail {
  const p = s.planned;
  const base = {
    kindLabel: s.kind === "strength" ? "LIFTING" : s.kind === "run" ? "RUN" : "HYROX",
    when: `${dayLabel(s.date)}${s.time ? ` · ${s.time}` : ""}`,
    title: s.title.toUpperCase(),
    notes: (p?.notes as string | null | undefined) ?? "",
  };
  const min = p?.duration_minutes ? `~${p.duration_minutes} min` : "—";
  if (!p) return { ...base, stats: [], listTitle: "", items: [] };
  if (s.kind === "strength") {
    const ex = (p as StrengthSession).exercises;
    return {
      ...base,
      stats: [{ v: min, k: "Duration" }, { v: String(ex.length), k: "Exercises" }, { v: String(ex.reduce((a, e) => a + (e.sets || 0), 0)), k: "Working sets" }],
      listTitle: "EXERCISES",
      items: ex.map((e) => ({
        name: e.title, target: plannedTarget(e),
        sub: [e.warmup_sets ? `+${e.warmup_sets} warm-up` : "", e.rest_seconds ? `rest ${fmtS(e.rest_seconds)}` : "", e.notes ?? ""].filter(Boolean).join(" · "),
      })),
    };
  }
  if (s.kind === "run") {
    const r = p as RunWorkout;
    const items: DetailItem[] = [];
    if (r.warmup_km) items.push({ name: "Warm-up", target: `${r.warmup_km} km`, sub: "Easy" });
    for (const iv of r.intervals ?? []) {
      const what = cap(iv.type ?? "interval").toLowerCase();
      items.push({
        name: iv.distance_km ? `${iv.distance_km} km ${what}` : `${iv.duration_minutes ?? ""} min ${what}`.trim(),
        target: iv.pace ? `${dash(iv.pace)} /km` : "",
        sub: [iv.duration_minutes ? `~${iv.duration_minutes} min` : "", iv.recovery && iv.recovery !== "0" ? `${iv.recovery} recovery` : ""].filter(Boolean).join(" · "),
      });
    }
    if (r.cooldown_km) items.push({ name: "Cool-down", target: `${r.cooldown_km} km`, sub: "Easy" });
    if (!items.length) {
      const t = cap(r.workout_type);
      items.push({
        name: /run$/i.test(t) ? t : `${t} run`, target: `${r.distance_km} km`,
        sub: [r.duration_minutes ? `~${r.duration_minutes} min` : "", r.target_rpe ? `RPE ${r.target_rpe}` : ""].filter(Boolean).join(" · "),
      });
    }
    return {
      ...base,
      stats: [{ v: `${r.distance_km} km`, k: "Distance" }, { v: dash(r.pace_range) || "—", k: "Pace /km" },
        { v: r.hr_range_low && r.hr_range_high ? `${r.hr_range_low}–${r.hr_range_high}` : "—", k: "Heart rate" }],
      listTitle: "STRUCTURE", items,
    };
  }
  const h = p as HyroxSession;
  const rounds = h.rounds ?? 1;
  return {
    ...base,
    stats: [{ v: min, k: "Duration" }, { v: String(rounds), k: "Rounds" }, { v: h.target_rpe ? `RPE ${h.target_rpe}` : "—", k: "Effort" }],
    listTitle: `${rounds} ROUND${rounds > 1 ? "S" : ""}${h.rest_between_rounds_seconds ? ` · ${fmtS(h.rest_between_rounds_seconds)} BETWEEN` : ""}`,
    items: h.segments.map((g) => ({
      name: stationName(g), target: stationTarget(g),
      sub: [g.rest_after_seconds ? `rest ${fmtS(g.rest_after_seconds)}` : "", g.notes ?? ""].filter(Boolean).join(" · "),
    })),
    ...(h.warmup?.length ? { before: { title: "WARM-UP", items: prepDetail(h.warmup) } } : {}),
    ...(h.cooldown?.length ? { after: { title: "COOL-DOWN", items: prepDetail(h.cooldown) } } : {}),
  };
}

