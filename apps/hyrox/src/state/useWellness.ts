// Wellness data for Today's card and the Wellness tab: cache first, then refresh + re-read on mount,
// when the app comes back to the foreground, and when `refresh()` is called (opening the tab).
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { loadCache, readWellness, refreshWellness, saveCache, type WellnessData } from "../lib/wellnessdata";

export function useWellness(today: string) {
  const [data, setData] = useState<WellnessData | null>(loadCache);
  const busy = useRef(false);
  const sync = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await refreshWellness(supabase);
      const w = await readWellness(supabase, today);
      setData(w);
      saveCache(w);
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
