// Station board (Progress → Stations): per station and variant (same distance / reps / load) my last, best and
// trend, and the gap to the coach's target when the plan gives one. Derived from the logs (phone + watch) by the
// same function `watch-plan` uses for `ls`, so both always agree.
import {
  buildSteps, resultsFromLog, STATION_KEYS, stationKey, stationName, variantKey, type HyroxPayload, type StationKey, type StationResult,
} from "../../supabase/functions/_shared/watch";
import { fmtS } from "./dates";
import { findPlanned } from "./plan";
import type { LogMap, Plan } from "./types";

export interface BoardRow {
  key: string;
  station: StationKey;
  name: string;
  variant: string;
  /** Newest first. */
  results: StationResult[];
  last: number;
  best: number;
  /** Last minus the average of the up-to-5 before it (within the last 6): negative = faster. null with one result. */
  trend: number | null;
  target: number | null;
  /** Last minus target: negative = ahead of the target. */
  gap: number | null;
}

export const variantText = (r: Pick<StationResult, "dist" | "reps" | "load">): string =>
  [r.dist ? `${r.dist} m` : "", r.reps ? `${r.reps} reps` : "", r.load ? `${r.load} kg` : ""].filter(Boolean).join(" · ");

export function allResults(logs: LogMap, plan: Plan | null): StationResult[] {
  const out: StationResult[] = [];
  for (const l of Object.values(logs)) {
    if (l.kind !== "hyrox") continue;
    const planned = l.planned_session_id && plan ? (findPlanned(plan, l.planned_session_id) as HyroxPayload | null) : null;
    out.push(...resultsFromLog(l, planned));
  }
  return out;
}

/** Coach targets by variant: `tt` from the plan's own pace / split, taken from the next planned session that has one
 *  (else the latest before today). */
export function targets(plan: Plan | null, today: string): Record<string, number> {
  const out: Record<string, { date: string; tt: number }> = {};
  for (const w of plan?.weeks ?? [])
    for (const h of w.hyrox_sessions)
      for (const s of buildSteps(h as unknown as HyroxPayload)) {
        if (!s.tt || (s.k !== "run" && s.k !== "stn")) continue;
        const k = variantKey(s.k === "run" ? "run" : stationKey(s.n), s.dist, s.reps, s.load);
        const cur = out[k];
        const better = !cur || (h.date >= today ? (cur.date < today || h.date < cur.date) : cur.date < today && h.date > cur.date);
        if (better) out[k] = { date: h.date, tt: s.tt };
      }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.tt]));
}

export function stationBoard(logs: LogMap, plan: Plan | null, today: string): BoardRow[] {
  const groups = new Map<string, StationResult[]>();
  for (const r of allResults(logs, plan)) {
    const k = variantKey(r.station, r.dist, r.reps, r.load);
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(r);
  }
  const tg = targets(plan, today);
  const rows: BoardRow[] = [];
  for (const [key, list] of groups) {
    const results = list.sort((a, b) => b.at.localeCompare(a.at) || b.logId.localeCompare(a.logId));
    const first = results[0];
    const last6 = results.slice(0, 6);
    const prev = last6.slice(1);
    const trend = prev.length ? Math.round(first.seconds - prev.reduce((a, r) => a + r.seconds, 0) / prev.length) : null;
    const target = tg[key] ?? null;
    rows.push({
      key, station: first.station, name: stationName(first.station, first.label), variant: variantText(first), results,
      last: first.seconds, best: Math.min(...results.map((r) => r.seconds)), trend, target, gap: target == null ? null : first.seconds - target,
    });
  }
  const order = (s: StationKey) => { const i = (STATION_KEYS as readonly string[]).indexOf(s); return i < 0 ? 99 : i; };
  return rows.sort((a, b) => order(a.station) - order(b.station) || a.variant.localeCompare(b.variant));
}

/** Station time colour: faster than before = gain (green), slower = loss (red), same or first result = flat (white). */
export type Tone = "gain" | "loss" | "flat";
export const trendTone = (trend: number | null): Tone => (trend == null || trend === 0 ? "flat" : trend < 0 ? "gain" : "loss");

/** "−0:08" (faster) / "+0:12" (slower) / "—". */
export const signedTime = (s: number | null): string => (s == null ? "—" : s === 0 ? "0:00" : `${s < 0 ? "−" : "+"}${fmtS(Math.abs(s))}`);
