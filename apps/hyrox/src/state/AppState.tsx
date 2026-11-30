// App-wide state: plan, logs, sync status. Reads the IndexedDB cache first (works offline),
// then refreshes from Supabase; every edit is cached + queued and pushed when online.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { openStore } from "../lib/store";
import { supabase, supabaseRemote } from "../lib/supabase";
import { createSync, mergeRemote, type SyncStatus } from "../lib/sync";
import type { LogMap, Plan, SessionLog } from "../lib/types";

export type AuthPhase = "booting" | "signed_out" | "ready";

interface AppCtx {
  phase: AuthPhase;
  plan: Plan | null;
  logs: LogMap;
  sync: SyncStatus;
  loaded: boolean; // a refresh finished (or failed) since boot
  save: (log: SessionLog) => void;
  feedback: (text: string, screen: string) => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AppCtx | null>(null);
const store = openStore();
const AUTH_KEY = "hyrox-auth";

export function AppProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<AuthPhase>("booting");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [logs, setLogs] = useState<LogMap>({});
  const [sync, setSync] = useState<SyncStatus>("ok");
  const [loaded, setLoaded] = useState(false);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const engine = useMemo(
    () => createSync({ store, remote: supabaseRemote(), isOnline: () => navigator.onLine, onStatus: setSync }),
    [],
  );

  const refresh = useCallback(async () => {
    const got = await engine.pull();
    if (got) {
      if (got.plan) setPlan(got.plan);
      // Keep any in-memory edit newer than what the pull returned.
      setLogs((cur) => mergeRemote(cur, Object.values(got.logs), new Set()));
    }
    setLoaded(true);
    await engine.push();
  }, [engine]);

  const loadCacheAndRefresh = useCallback(async () => {
    const [p, l] = await Promise.all([store.getPlan(), store.getLogs()]);
    setPlan(p);
    setLogs(l);
    setPhase("ready");
    setSync(navigator.onLine ? ((await store.outbox()).length ? "saving" : "ok") : "offline");
    await refresh();
  }, [refresh]);

  useEffect(() => {
    // Signed in = a stored session exists. Checked locally so the app opens offline even when the
    // access token has expired; supabase-js emits SIGNED_OUT if the session is really dead.
    if (localStorage.getItem(AUTH_KEY)) void loadCacheAndRefresh();
    else setPhase("signed_out");
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" && phaseRef.current !== "ready") void loadCacheAndRefresh();
      if (event === "SIGNED_OUT") setPhase("signed_out");
    });
    return () => data.subscription.unsubscribe();
  }, [loadCacheAndRefresh]);

  useEffect(() => {
    if (phase !== "ready") return;
    const onOnline = () => void refresh();
    const onOffline = () => setSync("offline");
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    const tick = setInterval(() => void engine.push(), 60_000);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(tick);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [phase, refresh, engine]);

  const save = useCallback((log: SessionLog) => {
    setLogs((m) => ({ ...m, [log.id]: log }));
    setSync(navigator.onLine ? "saving" : "offline");
    void store.saveLog(log).then(() => engine.schedule(700));
  }, [engine]);

  const feedback = useCallback((text: string, screen: string) => {
    void store.saveFeedback({ id: crypto.randomUUID(), text, screen, created_at: new Date().toISOString() })
      .then(() => engine.schedule(0));
  }, [engine]);

  const value = useMemo(() => ({ phase, plan, logs, sync, loaded, save, feedback, refresh }),
    [phase, plan, logs, sync, loaded, save, feedback, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp outside AppProvider");
  return c;
}
