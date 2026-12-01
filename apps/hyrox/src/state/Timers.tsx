// Rest timer (bar above the nav) and the one running stopwatch (per set / per station).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { beep, useNow } from "../lib/timers";

/** `next` = what comes after the rest ("Set 2", "Burpee broad jump"), shown on the rest bar. */
interface Rest { end: number; beeped: boolean; next: string }
interface Stopwatch { key: string; t0: number }

interface TimersCtx {
  rest: Rest | null;
  sw: Stopwatch | null;
  startRest: (seconds: number | null, next?: string) => void;
  adjustRest: (deltaSeconds: number) => void;
  clearRest: () => void;
  startSw: (key: string) => void;
  /** Stops the stopwatch; returns elapsed whole seconds. */
  stopSw: () => number;
  clearAll: () => void;
}

const Ctx = createContext<TimersCtx | null>(null);

export function TimersProvider({ children }: { children: ReactNode }) {
  const [rest, setRest] = useState<Rest | null>(null);
  const [sw, setSw] = useState<Stopwatch | null>(null);
  const swRef = useRef(sw);
  swRef.current = sw;
  const now = useNow(!!rest, 250);

  useEffect(() => {
    if (rest && !rest.beeped && now >= rest.end) {
      beep();
      setTimeout(beep, 600);
      setRest({ ...rest, beeped: true });
    }
  }, [now, rest]);

  const startRest = useCallback((s: number | null, next = "") => { if (s) setRest({ end: Date.now() + s * 1000, beeped: false, next }); }, []);
  const adjustRest = useCallback((d: number) =>
    setRest((r) => (r ? { ...r, end: r.end + d * 1000, beeped: d > 0 ? false : r.beeped } : r)), []);
  const clearRest = useCallback(() => setRest(null), []);
  const startSw = useCallback((key: string) => { setSw({ key, t0: Date.now() }); setRest(null); }, []);
  const stopSw = useCallback(() => {
    const s = swRef.current;
    setSw(null);
    return s ? Math.round((Date.now() - s.t0) / 1000) : 0;
  }, []);
  const clearAll = useCallback(() => { setRest(null); setSw(null); }, []);

  const value = useMemo(() => ({ rest, sw, startRest, adjustRest, clearRest, startSw, stopSw, clearAll }),
    [rest, sw, startRest, adjustRest, clearRest, startSw, stopSw, clearAll]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTimers(): TimersCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useTimers outside TimersProvider");
  return c;
}
