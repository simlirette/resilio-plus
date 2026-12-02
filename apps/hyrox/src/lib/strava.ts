// The app's Strava calls go through the `strava` Edge Function (it holds the Strava secrets).
import type { RunDetail, RunSummary } from "../../supabase/functions/strava/lib";
import { supabase } from "./supabase";

export type { RunDetail, RunSummary };

export class StravaError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

async function call<T>(body: object): Promise<T> {
  const { data, error } = await supabase.functions.invoke("strava", { body });
  if (error) {
    let code = "network", message = "Couldn't reach Strava. Check your connection.";
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      try { const j = await ctx.json() as { error?: string; message?: string }; code = j.error ?? code; message = j.message ?? message; } catch { /* keep the default */ }
    }
    throw new StravaError(code, message);
  }
  return data as T;
}

/** Runs from the last `days` days, newest first. */
export const stravaRuns = (days = 3) => call<{ runs: RunSummary[] }>({ action: "runs", days }).then((r) => r.runs);

/** One run with laps and km splits; refused when attached to another log. */
export const stravaRun = (id: string, logId: string) => call<{ run: RunDetail }>({ action: "run", id, log_id: logId }).then((r) => r.run);
