// Rest timer (bar at the bottom of the workout) and the one running stopwatch (per set / per station).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { beep, useNow } from "../lib/timers";

interface Rest { end: number; beeped: boolean }
interface Stopwatch { key: string; t0: number }

interface TimersCtx {
  rest: Rest | null;
  sw: Stopwatch | null;
  /** Rest ran out on its own: the next set's ▶ pulses until a timer is started. */
  cue: boolean;
  startRest: (seconds: number | null) => void;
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
  const [cue, setCue] = useState(false);
  const swRef = useRef(sw);
  swRef.current = sw;
  const now = useNow(!!rest, 250);

  useEffect(() => {
    if (rest && !rest.beeped && now >= rest.end) {
      beep();
      setTimeout(beep, 600);
      setRest({ ...rest, beeped: true });
      setCue(true);
    }
  }, [now, rest]);

  const startRest = useCallback((s: number | null) => {
    setCue(false);
    if (s) setRest({ end: Date.now() + s * 1000, beeped: false });
  }, []);
  const adjustRest = useCallback((d: number) =>
    setRest((r) => (r ? { end: r.end + d * 1000, beeped: d > 0 ? false : r.beeped } : r)), []);
  const clearRest = useCallback(() => setRest(null), []);
  const startSw = useCallback((key: string) => { setSw({ key, t0: Date.now() }); setRest(null); setCue(false); }, []);
  const stopSw = useCallback(() => {
    const s = swRef.current;
    setSw(null);
    return s ? Math.round((Date.now() - s.t0) / 1000) : 0;
  }, []);
  const clearAll = useCallback(() => { setRest(null); setSw(null); setCue(false); }, []);

  const value = useMemo(() => ({ rest, sw, cue, startRest, adjustRest, clearRest, startSw, stopSw, clearAll }),
    [rest, sw, cue, startRest, adjustRest, clearRest, startSw, stopSw, clearAll]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTimers(): TimersCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useTimers outside TimersProvider");
  return c;
}
