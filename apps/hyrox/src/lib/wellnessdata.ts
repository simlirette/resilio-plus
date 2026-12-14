// Wellness reads for the app (2a tables, RLS select-own) and the refresh call. Read-only: the app never writes them.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DayRow, StateRow } from "../../supabase/functions/_shared/wellness";
import { addDays } from "./dates";

export interface WellnessData { days: DayRow[]; states: StateRow[]; readAt: string }
/** 90-night chart + the 28 nights before its first night for the normal. */
export const WINDOW_DAYS = 120;
export const CACHE_KEY = "hyrox.wellness.v1";

export async function readWellness(client: SupabaseClient, today: string): Promise<WellnessData> {
  const [d, s] = await Promise.all([
    client.from("wellness_days").select("day, vals, src, rejected, resolved_at").gte("day", addDays(today, -WINDOW_DAYS)).order("day"),
    client.from("wellness_sync_state").select("source, last_attempt_at, last_success_at, last_error"),
  ]);
  if (d.error) throw d.error;
  if (s.error) throw s.error;
  return { days: (d.data ?? []) as DayRow[], states: (s.data ?? []) as StateRow[], readAt: new Date().toISOString() };
}

/** Ask the function to fetch Polar + Intervals.icu (it throttles itself). A failure is not an error screen. */
export async function refreshWellness(client: SupabaseClient): Promise<void> {
  try { await client.functions.invoke("wellness", { body: {} }); } catch { /* offline: stored data shows */ }
}

export function loadCache(): WellnessData | null {
  try {
    const v = localStorage.getItem(CACHE_KEY);
    const w = v ? (JSON.parse(v) as WellnessData) : null;
    return w && Array.isArray(w.days) && Array.isArray(w.states) ? w : null;
  } catch { return null; }
}
export function saveCache(w: WellnessData): void {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(w)); } catch { /* private mode / quota: the cache is optional */ }
}
