// Profile data for the Profile tab: the cached copy at once (works offline), then a fresh read on mount and when
// `refresh()` is called. `set` updates the screen after a successful save.
import { useCallback, useEffect, useState } from "react";
import { loadProfileCache, readProfile, saveProfileCache, type ProfileData } from "../lib/profiledata";
import { supabase } from "../lib/supabase";

export function useProfile() {
  const [data, setData] = useState<ProfileData | null>(loadProfileCache);
  const [offline, setOffline] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const d = await readProfile(supabase);
      setData(d);
      saveProfileCache(d);
      setOffline(false);
    } catch { setOffline(true); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const set = useCallback((f: (d: ProfileData) => ProfileData) => setData((cur) => {
    if (!cur) return cur;
    const next = f(cur);
    saveProfileCache(next);
    return next;
  }), []);
  return { data, offline, refresh, set };
}
