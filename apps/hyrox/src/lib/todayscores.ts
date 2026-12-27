// Today's scores for the app: wellness rows + logs + exercise bank → the pure scores module, plus the
// geometry of the rings and the two windows' charts. Pure: no React, no I/O.
import { normalOf, type Normal } from "../../supabase/functions/_shared/wellness";
import {
  polarLine, readiness, recovery, recoverySeries, sleepNights, usualRange,
  type Lookup, type Readiness, type Recovery, type ScoreLog,
} from "../../supabase/functions/_shared/scores";
import { fitnessView, type FitnessView, type Resolve } from "../../supabase/functions/_shared/fitness";
import { nameIndex, normName, type BankRow } from "./bank";
import type { FitnessData } from "./fitnessdata";
import type { LogMap } from "./types";
import type { WellnessData } from "./wellnessdata";
import { byDay, flat, val } from "./wellnessview";

/** Bank row by id, else by name or alias (the picker's names). */
export function bankLookup(bank: readonly BankRow[]): Lookup {
  const byId = new Map(bank.map((r) => [r.id, r]));
  const names = nameIndex([...bank]);
  return (id, title) => (id ? byId.get(id) : undefined) ?? byId.get(names[normName(title)] ?? "") ?? null;
}

export interface SleepToday { score: number | null; secs: number | null; normal: Normal; vals: Record<string, number> }
export interface TodayScores {
  recovery: Recovery;
  sleep: SleepToday;
  /** Fitness ring (phase 3): fit.score. */
  fitness: number | null;
  /** The Fitness window: parts, areas, what is missing, trend, "where you are now". */
  fit: FitnessView;
  readiness: Readiness;
  /** Recovery over 14 days ending today, and the usual range (25th–75th percentile of the 28 days before). */
  series: (number | null)[];
  range: [number, number] | null;
  /** Hours slept over the 7 nights ending last night. */
  nights: { day: string; secs: number | null }[];
  /** "Polar's last update was 2 days ago." when Polar failed or is stale. */
  polar: string | null;
}

export function todayScores(
  w: WellnessData | null, logs: LogMap, bank: readonly BankRow[], today: string, now: Date, f: FitnessData | null = null,
): TodayScores {
  const days = flat(w?.days ?? []);
  const look = bankLookup(bank);
  // the bank row's id; a log's own id still counts while the bank is not loaded yet
  const resolve: Resolve = (id, title) => look(id, title)?.id ?? id ?? null;
  const list = Object.values(logs) as ScoreLog[];
  const rec = recovery(days, list, look, today);
  const idx = byDay(w?.days ?? []);
  const sleepNormal = normalOf(days, "sleepSecs", today);
  const secs = val(idx, today, "sleepSecs");
  const vals = idx.get(today)?.vals ?? {};
  const sleep: SleepToday = { score: val(idx, today, "sleepScore"), secs, normal: sleepNormal, vals };
  const deltaSecs = sleepNormal.state === "ready" && secs !== null ? secs - sleepNormal.median : null;
  const fit = fitnessView({ rows: f?.rows ?? [], weights: f?.weights ?? [], birth: f?.birth ?? null, logs: list, resolve }, today);
  return {
    recovery: rec,
    sleep,
    fitness: fit.score,
    fit,
    readiness: readiness(rec, { score: sleep.score, deltaSecs }),
    series: recoverySeries(days, list, look, today, 14),
    range: usualRange(days, list, look, today),
    nights: sleepNights(days, today, 7),
    polar: polarLine(w?.states ?? [], now),
  };
}

// ---------------------------------------------------------------- geometry

/** stroke-dasharray for a score ring of radius r; null = empty track only. */
export function ringDash(score: number | null, r: number): string | null {
  if (score === null) return null;
  const c = 2 * Math.PI * r;
  return `${((Math.max(0, Math.min(100, score)) / 100) * c).toFixed(1)} ${c.toFixed(1)}`;
}

export interface Pt { i: number; x: number; y: number }
export interface RecoveryChart { path: string; gaps: Pt[]; today: Pt | null; band: { y: number; h: number } | null }

/** The 14-day line: earlier days as a line that breaks at gaps, today as the dot, the usual range as a band.
 *  `join`: the line runs on to today's dot (the Fitness trend). */
export function recoveryChart(
  series: readonly (number | null)[], range: [number, number] | null, w: number, h: number, join = false,
): RecoveryChart {
  const vals = [...series.filter((v): v is number => v !== null), ...(range ?? [])];
  const lo = vals.length ? Math.max(0, Math.floor(Math.min(...vals) - 5)) : 0;
  const hi = vals.length ? Math.min(100, Math.ceil(Math.max(...vals) + 5)) : 100;
  const pad = 8, n = series.length, last = n - 1;
  const x = (i: number) => (n > 1 ? pad + (i * (w - 2 * pad)) / (n - 1) : w / 2);
  const y = (v: number) => (hi === lo ? h / 2 : pad + ((hi - v) * (h - 2 * pad)) / (hi - lo));
  const r2 = (v: number) => Math.round(v * 10) / 10;
  let path = "", pen = false;
  const gaps: Pt[] = [];
  series.forEach((v, i) => {
    if (v === null) { pen = false; gaps.push({ i, x: r2(x(i)), y: r2(h / 2) }); return; }
    if (i === last && !join) return;
    path += `${pen ? "L" : "M"}${r2(x(i))} ${r2(y(v))}`;
    pen = true;
  });
  const t = series[last];
  return {
    path, gaps,
    today: t === null || t === undefined ? null : { i: last, x: r2(x(last)), y: r2(y(t)) },
    band: range ? { y: r2(y(range[1])), h: Math.max(4, r2(y(range[0]) - y(range[1]))) } : null,
  };
}

/** Bar heights (px) against the tallest bar or the normal, whichever is higher; null = no data. */
export function sleepBars(nights: readonly { day: string; secs: number | null }[], normal: number | null, max: number) {
  const top = Math.max(...nights.map((n) => n.secs ?? 0), normal ?? 0);
  const px = (s: number) => (top > 0 ? Math.round((s / top) * max) : 0);
  return { bars: nights.map((n) => ({ day: n.day, h: n.secs === null ? null : px(n.secs) })), normal: normal === null ? null : px(normal) };
}

export const STAGES = [
  { key: "deep", field: "deepSecs", name: "Deep", meaning: "repairs your muscles" },
  { key: "rem", field: "remSecs", name: "REM", meaning: "helps memory and mood" },
  { key: "light", field: "lightSecs", name: "Light", meaning: "most of a normal night" },
  { key: "awake", field: "interruptionSecs", name: "Awake", meaning: "" },
] as const;

/** Last night's stages in order; a stage with no value is left out. */
export function stageBar(vals: Record<string, number>) {
  return STAGES.flatMap((s) => (typeof vals[s.field] === "number" ? [{ ...s, secs: vals[s.field] }] : []));
}
