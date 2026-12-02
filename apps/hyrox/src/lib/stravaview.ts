// Strava runs in the LOG sheet: one row per run, and whether it is already attached elsewhere. Pure.
import type { RunSummary } from "../../supabase/functions/strava/lib";
import { dayLabel, fmtHMS, fmtS } from "./dates";
import type { LogMap } from "./types";

/** "Tue 1 Dec · 07:12" + "5.1 km · 31:20 · 6:08 /km". */
export function stravaRow(r: RunSummary): { when: string; stats: string } {
  const [d, t] = r.local.split("T");
  return {
    when: `${dayLabel(d)} · ${(t ?? "").slice(0, 5)}`,
    stats: [`${r.distance_km} km`, fmtHMS(r.moving_s), r.pace_s_per_km ? `${fmtS(r.pace_s_per_km)} /km` : ""].filter(Boolean).join(" · "),
  };
}

/** A Strava run attaches once: taken when another (non-deleted) log holds it, on the server or on this phone. */
export function takenBy(r: RunSummary, logs: LogMap, logId: string): string | null {
  if (r.attached_log_id && r.attached_log_id !== logId) return r.attached_log_id;
  const local = Object.values(logs).find((l) => !l.deleted && l.id !== logId && l.payload.strava_id === r.id);
  return local?.id ?? null;
}
