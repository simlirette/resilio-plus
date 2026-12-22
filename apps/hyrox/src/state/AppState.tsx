// App-wide state: plan, logs, sync status. Reads the IndexedDB cache first (works offline),
// then refreshes from Supabase; every edit is cached + queued and pushed when online.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { applyOverrides } from "../lib/overrides";
import { openStore, type OutboxEntry } from "../lib/store";
import { supabase, supabaseRemote } from "../lib/supabase";
import { createSync, mergeRemote, type SyncStatus } from "../lib/sync";
import { mergeTemplates } from "../lib/templates";
import type { LogMap, OverrideMap, Plan, SessionLog, SessionOverride, SessionTemplate, TemplateMap } from "../lib/types";

export type AuthPhase = "booting" | "signed_out" | "ready";

interface AppCtx {
  phase: AuthPhase;
  /** The coach's plan with the athlete's moves applied (what Today and Plan show). */
  plan: Plan | null;
  overrides: OverrideMap;
  logs: LogMap;
  sync: SyncStatus;
  loaded: boolean; // a refresh finished (or failed) since boot
  save: (log: SessionLog) => void;
  saveOverride: (o: SessionOverride) => void;
  /** Saved sessions ("My sessions"). */
  templates: TemplateMap;
  saveTemplate: (t: SessionTemplate) => void;
  feedback: (text: string, screen: string) => void;
  refresh: () => Promise<void>;
  /** Writes waiting for the network (the sync badge). */
  pending: OutboxEntry[];
  syncNow: () => Promise<void>;
}

const Ctx = createContext<AppCtx | null>(null);
const store = openStore();
const AUTH_KEY = "hyrox-auth";

export function AppProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<AuthPhase>("booting");
  const [rawPlan, setPlan] = useState<Plan | null>(null);
  const [overrides, setOverrides] = useState<OverrideMap>({});
  const [templates, setTemplates] = useState<TemplateMap>({});
  const plan = useMemo(() => (rawPlan ? applyOverrides(rawPlan, overrides) : null), [rawPlan, overrides]);
  const [logs, setLogs] = useState<LogMap>({});
  const [sync, setSync] = useState<SyncStatus>("ok");
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState<OutboxEntry[]>([]);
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
      setOverrides(got.overrides);
      // Merge, not replace: an edit made while the pull ran (the editor saves on every change) must stay.
      setTemplates((cur) => mergeTemplates(cur, Object.values(got.templates), new Set()));
      // Keep any in-memory edit newer than what the pull returned.
      setLogs((cur) => mergeRemote(cur, Object.values(got.logs), new Set()));
    }
    setLoaded(true);
    await engine.push();
  }, [engine]);

  const loadCacheAndRefresh = useCallback(async () => {
    const [p, l, o, t] = await Promise.all([store.getPlan(), store.getLogs(), store.getOverrides(), store.getTemplates()]);
    setPlan(p);
    setLogs(l);
    setOverrides(o);
    setTemplates(t);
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

  const refreshPending = useCallback(() => { void store.outbox().then(setPending); }, []);
  useEffect(refreshPending, [sync, refreshPending]);
  const syncNow = useCallback(async () => { await engine.push(); await refresh(); refreshPending(); }, [engine, refresh, refreshPending]);

  const save = useCallback((log: SessionLog) => {
    setLogs((m) => ({ ...m, [log.id]: log }));
    setSync(navigator.onLine ? "saving" : "offline");
    void store.saveLog(log).then(() => { engine.schedule(700); refreshPending(); });
  }, [engine, refreshPending]);

  const saveOverride = useCallback((o: SessionOverride) => {
    setOverrides((m) => ({ ...m, [o.planned_session_id]: o }));
    setSync(navigator.onLine ? "saving" : "offline");
    void store.saveOverride(o).then(() => { engine.schedule(700); refreshPending(); });
  }, [engine, refreshPending]);

  const saveTemplate = useCallback((t: SessionTemplate) => {
    setTemplates((m) => ({ ...m, [t.id]: t }));
    setSync(navigator.onLine ? "saving" : "offline");
    void store.saveTemplate(t).then(() => { engine.schedule(700); refreshPending(); });
  }, [engine, refreshPending]);

  const feedback = useCallback((text: string, screen: string) => {
    void store.saveFeedback({ id: crypto.randomUUID(), text, screen, created_at: new Date().toISOString() })
      .then(() => { engine.schedule(0); refreshPending(); });
  }, [engine, refreshPending]);

  const value = useMemo(() => ({ phase, plan, overrides, logs, sync, loaded, save, saveOverride, templates, saveTemplate, feedback, refresh, pending, syncNow }),
    [phase, plan, overrides, logs, sync, loaded, save, saveOverride, templates, saveTemplate, feedback, refresh, pending, syncNow]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp outside AppProvider");
  return c;
}
