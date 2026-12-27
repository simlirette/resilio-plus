// Fitness data for Today's ring and window: cache first, then a re-read on mount and when the app comes back to the
// foreground. Read-only: the coach writes fitness_inputs; the birthday and body weights come from Profile.
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { loadCache, readFitness, saveCache, type FitnessData } from "../lib/fitnessdata";

export function useFitness(today: string) {
  const [data, setData] = useState<FitnessData | null>(loadCache);
  const busy = useRef(false);
  const sync = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const f = await readFitness(supabase, today);
      setData(f);
      saveCache(f);
    } catch { /* offline or read error: keep what we have */ } finally { busy.current = false; }
  }, [today]);
  useEffect(() => {
    void sync();
    const on = () => { if (document.visibilityState === "visible") void sync(); };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [sync]);
  return { data, refresh: sync };
}
