// What Log (04), a logged session (08), a logged run (12), Progress (05) and one lift's history (11) show.
// Pure; Hevy imports and app logs are read the same way. Missing data → "—" or null, never a made-up number.
import { addDays, dayLabel, daysBetween, fmtHMS, fmtS, monShort, parseIso, shortDate } from "./dates";
import { workoutSeconds } from "./logs";
import { plannedTarget } from "./planview";
import type { Kind, LogMap, LogSet, Plan, SessionLog, StrengthSession } from "./types";

const kg = (v: number) => String(Math.round(v * 2) / 2);
const live = (logs: LogMap) => Object.values(logs).filter((l) => !l.deleted);
const newestFirst = (a: SessionLog, b: SessionLog) => (b.date + (b.started_at ?? "")).localeCompare(a.date + (a.started_at ?? ""));
const monday = (date: string) => addDays(date, -((parseIso(date).getDay() + 6) % 7));
const DOW = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
const working = (sets: LogSet[]) => sets.filter((s) => s.done && s.type !== "warmup");
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** Session length in seconds: the saved duration, else start → end. */
export function logDuration(l: SessionLog): number | null {
  if (l.payload.duration_seconds) return l.payload.duration_seconds;
  return l.started_at && l.ended_at ? workoutSeconds(l) : null;
}

const workingSets = (l: SessionLog) => (l.payload.exercises ?? []).reduce((a, e) => a + working(e.sets).length, 0);

/** "4.5 t" of working sets (weight × reps). */
export function volumeText(l: SessionLog): string {
  const v = (l.payload.exercises ?? []).flatMap((e) => working(e.sets)).reduce((a, s) => a + (s.weight_kg ?? 0) * (s.reps ?? 0), 0);
  return v ? `${(Math.round(v / 100) / 10).toFixed(1)} t` : "—";
}

/** Row meta: "82 min · 16 sets · RPE 7", "13 min · 6:51 /km". */
export function logMeta(l: SessionLog): string {
  if (l.status === "planned") return "Planned";
  if (l.status === "missed") return "Missed";
  if (l.status === "in_progress") return "In progress";
  const d = logDuration(l);
  const min = d ? `${Math.round(d / 60)} min` : "";
  if (l.kind === "run") {
    const km = l.payload.distance_km;
    return [min, d && km ? `${fmtS(d / km)} /km` : ""].filter(Boolean).join(" · ") || "—";
  }
  const rpe = l.rpe ? `RPE ${l.rpe}` : "";
  if (l.kind === "hyrox" && l.source === "watch") {
    const n = l.payload.steps?.length ?? 0;
    return [min, `${n} step${n === 1 ? "" : "s"}`, rpe].filter(Boolean).join(" · ");
  }
  if (l.kind === "hyrox") {
    const items = l.payload.items ?? [];
    return [min, `${items.filter((x) => x.done).length} / ${items.length} stations`, rpe].filter(Boolean).join(" · ");
  }
  const n = workingSets(l);
  return [min, `${n} set${n === 1 ? "" : "s"}`, rpe].filter(Boolean).join(" · ");
}

const KIND_WORD: Record<Kind, string> = { strength: "Lifting", run: "Running", hyrox: "HYROX" };

/** "Lifting · Mon 30 Nov · 14:48–16:10". A run typed into the app has no real time of day: none shown. */
export function logHeader(l: SessionLog): string {
  const t = l.started_at && !(l.kind === "run" && l.source === "app")
    ? `${time(l.started_at)}${l.ended_at && time(l.ended_at) !== time(l.started_at) ? `–${time(l.ended_at)}` : ""}` : "";
  return [KIND_WORD[l.kind], dayLabel(l.date), t].filter(Boolean).join(" · ");
}

const setText = (s: LogSet) => {
  if (s.duration_seconds && !s.reps) return `${s.type === "warmup" ? "W " : ""}${fmtS(s.duration_seconds)}`;
  return `${s.type === "warmup" ? "W " : ""}${s.weight_kg != null ? kg(s.weight_kg) : "BW"} × ${s.reps ?? "—"}`;
};

/** 08 "What you did": every exercise, its done sets as text, the plan in grey, skipped ones marked. */
export function loggedExercises(l: SessionLog) {
  return (l.payload.exercises ?? []).map((e) => {
    const done = e.sets.filter((s) => s.done);
    return {
      name: e.title, plan: e.target ? plannedTarget(e.target).replace(/ kg$/, "") : "", sets: done.map(setText), skipped: !done.length,
      ...(e.replaces ? { replaces: e.replaces.title } : {}),
    };
  });
}

/** 12 stats. Avg HR comes with Strava (V3). */
export function runStats(l: SessionLog) {
  const km = l.payload.distance_km, d = l.payload.duration_seconds;
  return {
    distance: km != null ? `${km} km` : "—", time: d ? fmtHMS(d) : "—",
    pace: km && d ? fmtS(d / km) : "—", hr: l.payload.avg_hr ? String(l.payload.avg_hr) : "—",
  };
}

/** SPLITS table of a Strava run: device laps when there are several, else Strava's km splits. */
export function runSplits(l: SessionLog): { km: string; pace: string; avg: string; max: string }[] {
  const laps = l.payload.laps ?? [];
  const list = laps.length > 1 ? laps : l.payload.splits ?? [];
  let at = 0;
  return list.map((x) => {
    at += x.distance_km;
    return {
      km: Math.abs(x.distance_km - 1) < 0.05 ? String(Math.round(at)) : String(Math.round(at * 100) / 100),
      pace: x.pace_s_per_km ? fmtS(x.pace_s_per_km) : "—", avg: x.avg_hr ? String(x.avg_hr) : "—", max: x.max_hr ? String(x.max_hr) : "—",
    };
  });
}

// ---- 04 Log list ----

export type LogFilter = "all" | Kind;

export interface LogRow { id: string; day: string; num: number; kind: Kind; title: string; fromHevy: boolean; fromWatch: boolean; meta: string; note: string }

function weekTitle(start: string, today: string): string {
  const end = addDays(start, 6);
  if (start === monday(today)) return "THIS WEEK";
  const a = parseIso(start), b = parseIso(end);
  const mon = (d: Date) => monShort(d).toUpperCase();
  const range = a.getMonth() === b.getMonth() ? `${a.getDate()}–${b.getDate()} ${mon(b)}` : `${a.getDate()} ${mon(a)}–${b.getDate()} ${mon(b)}`;
  return start === addDays(monday(today), -7) ? `LAST WEEK · ${range}` : range;
}

export function weekGroups(logs: LogMap, today: string, filter: LogFilter) {
  // The Log tab is what happened: a session planned ahead is not in it until it is started.
  const list = live(logs).filter((l) => l.status !== "planned" && (filter === "all" || l.kind === filter)).sort(newestFirst);
  const groups: { start: string; title: string; summary: string; rows: LogRow[] }[] = [];
  for (const l of list) {
    const start = monday(l.date);
    let g = groups.find((x) => x.start === start);
    if (!g) groups.push((g = { start, title: weekTitle(start, today), summary: "", rows: [] }));
    g.rows.push({
      id: l.id, day: DOW[(parseIso(l.date).getDay() + 6) % 7], num: parseIso(l.date).getDate(), kind: l.kind, title: l.title,
      fromHevy: l.source === "hevy", fromWatch: l.source === "watch", meta: logMeta(l), note: (l.notes ?? "").split("\n")[0].trim(),
    });
  }
  for (const g of groups) {
    const inWeek = live(logs).filter((l) => monday(l.date) === g.start);
    const km = inWeek.filter((l) => l.kind === "run" && l.status === "done").reduce((a, l) => a + (l.payload.distance_km ?? 0), 0);
    const n = g.rows.length;
    g.summary = `${n} session${n === 1 ? "" : "s"} · ${Math.round(km * 10) / 10} km`;
  }
  return groups;
}

// ---- 05 Progress / 11 one lift ----

export interface LiftPoint { date: string; kg: number; reps: number; logId: string; title: string }

const best = (sets: LogSet[]) =>
  working(sets).filter((s) => s.weight_kg != null && s.reps != null)
    .sort((a, b) => b.weight_kg! - a.weight_kg! || b.reps! - a.reps!)[0];

/** Best working set per session for one exercise, oldest first (sessions without a weighted set skipped). */
export function exerciseHistory(logs: LogMap, templateId: string): LiftPoint[] {
  const out: LiftPoint[] = [];
  for (const l of live(logs).filter((x) => x.kind === "strength" && x.status === "done").sort(newestFirst).reverse())
    for (const e of l.payload.exercises ?? []) {
      if (e.template_id !== templateId) continue;
      const b = best(e.sets);
      if (b) out.push({ date: l.date, kg: b.weight_kg!, reps: b.reps!, logId: l.id, title: e.title });
      break;
    }
  return out;
}

const pair = (p: LiftPoint) => `${kg(p.kg)} × ${p.reps}`;

function delta(cur: LiftPoint, prev: LiftPoint | undefined): { delta: string; up: boolean } {
  if (!prev) return { delta: "—", up: false };
  const dk = Math.round((cur.kg - prev.kg) * 10) / 10;
  if (dk) return { delta: `${dk > 0 ? "+" : "−"}${kg(Math.abs(dk))} kg`, up: dk > 0 };
  const dr = cur.reps - prev.reps;
  if (dr) return { delta: `${dr > 0 ? "+" : "−"}${Math.abs(dr)} rep${Math.abs(dr) === 1 ? "" : "s"}`, up: dr > 0 };
  return { delta: "=", up: false };
}

/** Key lift categories, matched on the exercise name (Hevy titles). Leg press is not a press; a rowing machine is not a row. */
const KEY_LIFTS: { cat: string; match: RegExp; not?: RegExp }[] = [
  { cat: "Squat", match: /squat/i },
  { cat: "Press", match: /press/i, not: /leg press/i },
  { cat: "Deadlift", match: /deadlift|\brdl\b/i },
  { cat: "Row", match: /\brow\b/i },
];

export interface KeyLift { cat: string; id: string | null; name: string; when: string; best: string; delta: string; up: boolean }

/** Latest squat, press, deadlift and row type (first one in the newest session that has one, with a weight);
 *  change vs that exercise's session before. A category with nothing logged says so. */
export function keyLifts(logs: LogMap, today: string): KeyLift[] {
  const sessions = live(logs).filter((x) => x.kind === "strength" && x.status === "done").sort(newestFirst);
  return KEY_LIFTS.map(({ cat, match, not }) => {
    for (const l of sessions)
      for (const e of l.payload.exercises ?? []) {
        if (!e.template_id || !match.test(e.title) || not?.test(e.title) || !best(e.sets)) continue;
        const h = exerciseHistory(logs, e.template_id);
        const cur = h.at(-1)!;
        return { cat, id: e.template_id, name: cur.title, when: cur.date === today ? `Today · ${shortDate(cur.date)}` : shortDate(cur.date), best: pair(cur), ...delta(cur, h.at(-2)) };
      }
    return { cat, id: null, name: cat, when: "Nothing logged yet", best: "—", delta: "", up: false };
  });
}

export interface Chart { pts: { x: number; y: number; last: boolean }[]; gaps: { x: number; label: string }[]; lo: number; hi: number; grid: { y: number; v: number }[]; first: string; lastLabel: string }

/** Best set per session: sessions evenly spaced, gaps over 6 weeks labelled. 354 × 190 like the design. */
export function chartModel(h: LiftPoint[]): Chart {
  const X0 = 40, X1 = 342, top = 14, bot = 166;
  const ks = h.map((p) => p.kg);
  // Round 10s with some room, so a flat line never sits on the axis.
  const lo = h.length ? Math.max(0, Math.floor((Math.min(...ks) - 2.5) / 10) * 10) : 0;
  let hi = h.length ? Math.ceil((Math.max(...ks) + 2.5) / 10) * 10 : 10;
  if (hi <= lo) hi = lo + 10;
  const Y = (v: number) => Math.round(bot - ((v - lo) / (hi - lo)) * (bot - top));
  const X = (i: number) => (h.length > 1 ? Math.round(X0 + (i * (X1 - X0)) / (h.length - 1)) : (X0 + X1) / 2);
  const pts = h.map((p, i) => ({ x: X(i), y: Y(p.kg), last: i === h.length - 1 }));
  const gaps = [];
  for (let i = 1; i < h.length; i++) {
    const days = daysBetween(h[i - 1].date, h[i].date);
    if (days > 42) gaps.push({ x: (pts[i - 1].x + pts[i].x) / 2, label: `${Math.floor(days / 7)} weeks off` });
  }
  const grid = [];
  for (let v = lo; v <= hi; v += 10) grid.push({ y: Y(v), v });
  const mon = (d: string) => monShort(parseIso(d));
  return { pts, gaps, lo, hi, grid, first: h.length ? mon(h[0].date) : "", lastLabel: h.length ? mon(h.at(-1)!.date) : "" };
}

/** 11 header, stats and recent sessions. Next = the next planned session with this exercise. */
export function liftDetail(logs: LogMap, plan: Plan | null, templateId: string, today: string) {
  const h = exerciseHistory(logs, templateId);
  const last = h.at(-1);
  const top = [...h].sort((a, b) => b.kg - a.kg || b.reps - a.reps || a.date.localeCompare(b.date))[0];
  let next: { date: string; load: number | null } | null = null;
  for (const w of plan?.weeks ?? [])
    for (const s of w.strength_sessions as StrengthSession[]) {
      const e = s.exercises.find((x) => x.exercise_template_id === templateId);
      if (e && s.date >= today && (!next || s.date < next.date)) next = { date: s.date, load: e.load_kg ?? null };
    }
  const first = h[0] ? parseIso(h[0].date) : null;
  const since = first ? first.toLocaleDateString("en-GB", { month: "long", ...(first.getFullYear() !== parseIso(today).getFullYear() ? { year: "numeric" } : {}) }) : "";
  return {
    title: (last?.title ?? "").toUpperCase(),
    sub: `Lifting · ${h.length} session${h.length === 1 ? "" : "s"}${since ? ` since ${since}` : ""}`,
    stats: [
      { v: last ? pair(last) : "—", k: last ? `Last · ${shortDate(last.date)}` : "Last" },
      { v: top ? pair(top) : "—", k: top ? `Best · ${shortDate(top.date)}` : "Best" },
      { v: next?.load != null ? kg(next.load) : "—", k: next ? `Next · ${dayLabel(next.date)}` : "Next" },
    ],
    recent: [...h].reverse().slice(0, 6).map((p) => ({ d: shortDate(p.date), s: `${kg(p.kg)} kg × ${p.reps}` })),
    history: h,
  };
}

/** Run km of the n weeks before this one, from runs logged here (null = nothing logged that week). */
export function runWeeks(logs: LogMap, today: string, n = 11) {
  const thisMon = monday(today);
  return Array.from({ length: n }, (_, i) => {
    const start = addDays(thisMon, -7 * (n - i));
    const runs = live(logs).filter((l) => l.kind === "run" && l.status === "done" && monday(l.date) === start && l.payload.distance_km != null);
    return { start, km: runs.length ? Math.round(runs.reduce((a, l) => a + (l.payload.distance_km ?? 0), 0) * 10) / 10 : null };
  });
}
