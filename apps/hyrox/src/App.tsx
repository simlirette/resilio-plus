import { useEffect, useState } from "react";
import { fmtHMS, fmtS, todayIso } from "./lib/dates";
import { buildLastIndex } from "./lib/history";
import { markMissed, newExtraLog, newPlannedLog } from "./lib/logs";
import { weekIndexOf } from "./lib/plan";
import { supabaseConfigured } from "./lib/supabase";
import { keepAwake, unlockAudio, useNow } from "./lib/timers";
import type { SessionLog, SessionRef } from "./lib/types";
import { RestBar, Sheet, useWorkoutSeconds } from "./components/ui";
import History from "./screens/History";
import LogScreen from "./screens/LogScreen";
import PlanWeek from "./screens/PlanWeek";
import SignIn from "./screens/SignIn";
import Today from "./screens/Today";
import { AppProvider, useApp } from "./state/AppState";
import { TimersProvider, useTimers } from "./state/Timers";

type View = "today" | "plan" | "history";
type Open = { id: string; draft: SessionLog | null } | null;

const nowIso = () => new Date().toISOString();

/** Today's date, refreshed when the app comes back to the foreground on a new day. */
function useToday() {
  const [today, setToday] = useState(todayIso);
  useEffect(() => {
    const check = () => setToday(todayIso());
    document.addEventListener("visibilitychange", check);
    const t = setInterval(check, 60_000);
    return () => { document.removeEventListener("visibilitychange", check); clearInterval(t); };
  }, []);
  return today;
}

/** Minimised workout: slim bar above the tabs, tap to go back. */
function WorkoutBar({ log, onOpen }: { log: SessionLog; onOpen: () => void }) {
  const { rest } = useTimers();
  const { secs } = useWorkoutSeconds(log);
  const now = useNow(!!rest, 500);
  const left = rest ? (rest.end - now) / 1000 : 0;
  return (
    <button className="wk-mini" onClick={onOpen}>
      <span className="label">Workout in progress</span>
      {rest && <span className="num r">{left < 0 ? `Rest +${fmtS(-left)}` : `Rest ${fmtS(left)}`}</span>}
      <span className="num">{fmtHMS(secs ?? 0)}</span>
    </button>
  );
}

/** Screen stays on while a log is open (full screen or minimised). Fails silently. */
function useKeepAwake(on: boolean) {
  useEffect(() => {
    if (!on) return;
    void keepAwake(true);
    const again = () => { if (document.visibilityState === "visible") void keepAwake(true); };
    document.addEventListener("visibilitychange", again);
    return () => { document.removeEventListener("visibilitychange", again); void keepAwake(false); };
  }, [on]);
}

function Shell() {
  const { plan, logs, save, feedback } = useApp();
  const { stopSw, sw } = useTimers();
  const today = useToday();
  const [view, setView] = useState<View>("today");
  const [open, setOpen] = useState<Open>(null);
  const [week, setWeek] = useState(0);
  const [missRef, setMissRef] = useState<SessionRef | null>(null);
  const [missText, setMissText] = useState("");
  const [fbOpen, setFbOpen] = useState(false);
  const [fbText, setFbText] = useState("");
  const [extraOpen, setExtraOpen] = useState(false);
  const [min, setMin] = useState(false);

  const existing = (id: string) => (logs[id] && !logs[id].deleted ? logs[id] : null);
  const openLog = open ? existing(open.id) ?? open.draft : null;
  /** Workout mode: a log fills the screen, tabs hidden. ⌄ minimises a started workout (it keeps
   *  running, a slim bar above the tabs brings it back); anything else ⌄ simply closes. */
  const full = !!openLog && !min;
  const running = !!openLog && openLog.status === "in_progress" && openLog.kind !== "run" && !!openLog.started_at && !!existing(openLog.id);
  useKeepAwake(!!openLog);

  const leave = () => { if (sw) stopSw(); setOpen(null); setMin(false); window.scrollTo(0, 0); };
  const minimise = () => { if (running) { setMin(true); window.scrollTo(0, 0); } else leave(); };
  /** Start: the log is created now and the workout clock runs from this tap. Opening from the plan
   *  or the Tomorrow list only previews it; the clock then starts at the first action. */
  const openRef = (s: SessionRef, start = false) => {
    const cur = existing(s.logId);
    window.scrollTo(0, 0);
    setMin(false);
    if (cur) { setOpen({ id: s.logId, draft: null }); return; }
    const fresh = newPlannedLog(s, buildLastIndex(logs, s.logId), nowIso());
    if (start && s.kind !== "run") { save(fresh); setOpen({ id: fresh.id, draft: null }); }
    else setOpen({ id: s.logId, draft: { ...fresh, started_at: null } });
  };
  const commit = (l: SessionLog) => {
    const first = open?.draft && l.started_at == null ? { ...l, started_at: nowIso() } : l;
    save(first);
    if (open?.draft) setOpen({ id: l.id, draft: null });
  };
  const startExtra = (kind: "strength" | "hyrox") => {
    const l = newExtraLog(today, `x_${crypto.randomUUID()}`, nowIso(), kind);
    save(l);
    setExtraOpen(false);
    setMin(false);
    setOpen({ id: l.id, draft: null });
    window.scrollTo(0, 0);
  };

  const go = (v: View) => {
    if (!min) leave();
    else window.scrollTo(0, 0);
    if (v === "plan" && plan) setWeek(Math.max(0, weekIndexOf(plan, today)));
    setView(v);
  };

  return (
    <>
      <main className={full ? "workout" : ""}>
        {full && openLog ? (
          <LogScreen key={openLog.id} log={openLog} saved={!!existing(openLog.id)} commit={commit} onBack={leave} onMin={minimise}
            onNote={() => { setFbText(""); setFbOpen(true); }} />
        ) : view === "today" ? (
          <Today today={today} onOpen={openRef} onMissed={(s) => { setMissRef(s); setMissText(""); }}
            onExtra={() => setExtraOpen(true)} />
        ) : view === "plan" ? (
          <PlanWeek today={today} week={week} setWeek={setWeek} onOpen={openRef} />
        ) : (
          <History onOpenLog={(id) => { setOpen({ id, draft: null }); setMin(false); window.scrollTo(0, 0); }} />
        )}
      </main>

      {full && <RestBar />}
      {min && openLog && <WorkoutBar log={openLog} onOpen={() => { setMin(false); window.scrollTo(0, 0); }} />}
      {!full && (
        <button className={`fab ${min ? "mini" : ""}`} aria-label="Note about the app" onClick={() => { setFbText(""); setFbOpen(true); }}>✎</button>
      )}
      {!full && (
        <nav className="tabs">
          {(["today", "plan", "history"] as View[]).map((v) => (
            <button key={v} className={view === v ? "on" : ""} onClick={() => go(v)}>{v[0].toUpperCase() + v.slice(1)}</button>
          ))}
        </nav>
      )}

      <Sheet open={!!missRef} onClose={() => setMissRef(null)}>
        <b>Mark as missed</b>
        <p className="mute">The coach sees it on Sunday. Why? (optional)</p>
        <textarea aria-label="Reason" value={missText} onChange={(e) => setMissText(e.target.value)} />
        <div className="row">
          <button onClick={() => setMissRef(null)}>Cancel</button>
          <button className="btn" onClick={() => {
            if (missRef) save(markMissed(missRef, existing(missRef.logId), missText.trim(), nowIso()));
            setMissRef(null);
          }}>Mark missed</button>
        </div>
      </Sheet>

      <Sheet open={extraOpen} onClose={() => setExtraOpen(false)}>
        <b>Log an extra session</b>
        <p className="mute">Not in the plan. What kind?</p>
        <div className="row">
          <button className="btn" onClick={() => startExtra("strength")}>Gym</button>
          <button className="btn" onClick={() => startExtra("hyrox")}>HYROX</button>
        </div>
        <div className="row"><button onClick={() => setExtraOpen(false)}>Cancel</button></div>
      </Sheet>

      <Sheet open={fbOpen} onClose={() => setFbOpen(false)}>
        <b>Note about the app</b>
        <p className="mute">Anything to improve. Saved for the next version.</p>
        <textarea aria-label="Note about the app" value={fbText} onChange={(e) => setFbText(e.target.value)}
          placeholder="e.g. rest timer should start automatically" />
        <div className="row">
          <button onClick={() => setFbOpen(false)}>Cancel</button>
          <button className="btn" onClick={() => {
            const t = fbText.trim();
            if (t) feedback(t, openLog ? `log: ${openLog.title}` : view);
            setFbOpen(false);
          }}>Save note</button>
        </div>
      </Sheet>
    </>
  );
}

function Gate() {
  const { phase } = useApp();
  if (phase === "booting") return <main><p className="mute">Loading your plan…</p></main>;
  if (phase === "signed_out") return <SignIn />;
  return <Shell />;
}

export default function App() {
  useEffect(() => {
    window.addEventListener("pointerdown", unlockAudio, { passive: true });
    return () => window.removeEventListener("pointerdown", unlockAudio);
  }, []);
  if (!supabaseConfigured)
    return <main><h1>Not configured</h1><p className="mute">VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are missing in this build.</p></main>;
  return (
    <AppProvider>
      <TimersProvider>
        <Gate />
      </TimersProvider>
    </AppProvider>
  );
}
