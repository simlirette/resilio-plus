// Fitness reads for the app (phase 3): the coach's fitness_inputs rows (RLS select-own, read-only), every body weight
// and the birthday from Profile. Kept in localStorage so Today's ring shows offline.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FitnessRow } from "../../supabase/functions/_shared/fitness";
import { addDays } from "./dates";

export interface FitnessData { rows: FitnessRow[]; weights: { day: string; kg: number }[]; birth: string | null; readAt: string }
/** 12-week trend + 28-day change + the 60 days an estimate counts, with room to spare. */
export const FITNESS_DAYS = 400;
export const CACHE_KEY = "hyrox.fitness.v2";
const ROW_COLS = "day, vdot, confidence, source, race_distance, race_time_s, max_hr, max_hr_day, vo2max";
/** numeric columns come back as text; empty stays empty (never 0). */
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export async function readFitness(client: SupabaseClient, today: string): Promise<FitnessData> {
  const [r, w, p] = await Promise.all([
    client.from("fitness_inputs").select(ROW_COLS).gte("day", addDays(today, -FITNESS_DAYS)).order("day"),
    client.from("body_weights").select("day, kg").order("day"),
    client.from("athlete_profile").select("birth_date").limit(1).maybeSingle(),
  ]);
  for (const x of [r, w, p]) if (x.error) throw x.error;
  return {
    rows: ((r.data ?? []) as FitnessRow[]).map((x) => ({ ...x, vdot: num(x.vdot), vo2max: num(x.vo2max) })),
    weights: ((w.data ?? []) as { day: string; kg: number | string }[]).map((x) => ({ day: x.day, kg: Number(x.kg) })),
    birth: (p.data as { birth_date: string | null } | null)?.birth_date ?? null,
    readAt: new Date().toISOString(),
  };
}

export function loadCache(): FitnessData | null {
  try {
    const v = localStorage.getItem(CACHE_KEY);
    const f = v ? (JSON.parse(v) as FitnessData) : null;
    return f && Array.isArray(f.rows) && Array.isArray(f.weights) ? f : null;
  } catch { return null; }
}
export function saveCache(f: FitnessData): void {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(f)); } catch { /* private mode / quota: the cache is optional */ }
}
