import { useEffect, useState } from "react";
import { addDays, parseIso, todayIso } from "./lib/dates";
import { buildLastIndex } from "./lib/history";
import { markMissed, newExtraLog, newPlannedLog } from "./lib/logs";
import { weekIndexOf } from "./lib/plan";
import { supabaseConfigured } from "./lib/supabase";
import { keepAwake, unlockAudio } from "./lib/timers";
import type { LogMap, SessionLog, SessionRef } from "./lib/types";
import AppNoteSheet from "./components/AppNoteSheet";
import { Icon, type IconName } from "./components/Icon";
import LiveBar from "./components/LiveBar";
import ExtraSheet from "./components/ExtraSheet";
import { CancelSheet, MoveSheet, StravaSheet } from "./components/PlannedActions";
import { Sheet2 } from "./components/workout/parts";
import WorkoutScreen from "./components/workout/WorkoutScreen";
import ExerciseHistory from "./screens/ExerciseHistory";
import HrvDetail from "./screens/HrvDetail";
import { LoggedRun, LoggedSession } from "./screens/LoggedSession";
import LogList from "./screens/LogList";
import LogScreen from "./screens/LogScreen";
import Plan, { type PlanUi } from "./screens/Plan";
import Progress from "./screens/Progress";
import SessionDetail from "./screens/SessionDetail";
import Settings from "./screens/Settings";
import StationHistory from "./screens/StationHistory";
import type { BoardRow } from "./lib/stations";
import SignIn from "./screens/SignIn";
import Today from "./screens/Today";
import Wellness from "./screens/Wellness";
import { AppProvider, useApp } from "./state/AppState";
import { TimersProvider, useTimers } from "./state/Timers";
import { useWellness } from "./state/useWellness";

type View = "today" | "plan" | "history" | "progress" | "wellness";
type Open = { id: string; draft: SessionLog | null } | null;

const TABS: { v: View; label: string; icon: IconName }[] = [
  { v: "today", label: "Today", icon: "house" },
  { v: "plan", label: "Plan", icon: "calendar" },
  { v: "history", label: "Log", icon: "lines" },
  { v: "progress", label: "Progress", icon: "bars" },
  { v: "wellness", label: "Wellness", icon: "pulse" },
];

/** Lifting and HYROX sessions open in the full-screen workout (01, 07); runs and missed ones don't. */
const isWorkout = (l: SessionLog) => l.kind !== "run" && l.status !== "missed";

/** The session running today (started, not finished), newest first: shown in the live bar once minimised. */
function runningLog(logs: LogMap, today: string): SessionLog | null {
  return Object.values(logs)
    .filter((l) => !l.deleted && l.status === "in_progress" && isWorkout(l) && !!l.started_at && l.date === today)
    .sort((a, b) => (b.started_at ?? "").localeCompare(a.started_at ?? ""))[0] ?? null;
}

/** Screen on while a workout is open or running in the background. */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on) return;
    void keepAwake(true);
    const again = () => { if (document.visibilityState === "visible") void keepAwake(true); };
    document.addEventListener("visibilitychange", again);
    return () => { document.removeEventListener("visibilitychange", again); void keepAwake(false); };
  }, [on]);
}

const nowIso = () => new Date().toISOString();
/** Month view opens on the month of this week's Sunday (30 Nov → December), so the whole week is in it. */
const weekMonth = (date: string) => addDays(date, 6 - ((parseIso(date).getDay() + 6) % 7)).slice(0, 7);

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

function Shell() {
  const { plan, logs, save } = useApp();
  const { stopSw, sw } = useTimers();
  const today = useToday();
  const wellness = useWellness(today);
  /** Day selected in the Wellness tab; back to today when the app wakes up on a new day. */
  const [wDay, setWDay] = useState(today);
  useEffect(() => setWDay(today), [today]);
  const [hrvOpen, setHrvOpen] = useState(false);
  const [view, setView] = useState<View>("today");
  const [open, setOpen] = useState<Open>(null);
  const [planUi, setPlanUiState] = useState<PlanUi>(() => ({ view: "week", week: 0, month: weekMonth(today), day: today }));
  const setPlanUi = (p: Partial<PlanUi>) => setPlanUiState((u) => ({ ...u, ...p }));
  /** Session details page (03), opened from Plan or from Today's Tomorrow row. */
  const [detail, setDetail] = useState<{ s: SessionRef; from: string } | null>(null);
  /** A logged session (08) or run (12), and one lift's history (11): full pages over the tabs. */
  const [logPage, setLogPage] = useState<{ id: string; from: string } | null>(null);
  const [liftPage, setLiftPage] = useState<string | null>(null);
  const [stationPage, setStationPage] = useState<BoardRow | null>(null);
  const [missRef, setMissRef] = useState<SessionRef | null>(null);
  const [cancelRef, setCancelRef] = useState<SessionRef | null>(null);
  const [logRef, setLogRef] = useState<SessionRef | null>(null);
  const [moveRef, setMoveRef] = useState<SessionRef | null>(null);
  const [missText, setMissText] = useState("");
  const [fbOpen, setFbOpen] = useState(false);
  const [extraOpen, setExtraOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const existing = (id: string) => (logs[id] && !logs[id].deleted ? logs[id] : null);
  const openLog = open ? existing(open.id) ?? open.draft : null;
  const workout = openLog && isWorkout(openLog) ? openLog : null;
  const live = openLog ? null : runningLog(logs, today);
  useWakeLock(!!live || workout?.status === "in_progress");

  const leave = () => { if (sw) stopSw(); setOpen(null); window.scrollTo(0, 0); };
  /** Down chevron: back to the tabs; the session keeps running (clock, set timer, rest) and the live bar shows it. */
  const minimise = () => { setOpen(null); window.scrollTo(0, 0); };
  const noteOn = workout ? `Workout · ${workout.title}` : "";
  /** Start: the log is created now and the workout clock runs from this tap. Opening from the plan
   *  or the Tomorrow list only previews it; the clock then starts at the first action. */
  const openRef = (s: SessionRef, start = false) => {
    const cur = existing(s.logId);
    window.scrollTo(0, 0);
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
    setOpen({ id: l.id, draft: null });
    window.scrollTo(0, 0);
  };

  /** Done → its log page (08 / 12); missed or still running → the log itself. */
  const viewLog = (id: string, from: string) => {
    const l = existing(id);
    if (l?.status === "done") setLogPage({ id, from });
    else { setOpen({ id, draft: null }); window.scrollTo(0, 0); }
  };
  const go = (v: View) => {
    leave();
    setDetail(null);
    setLogPage(null);
    setLiftPage(null);
    setStationPage(null);
    setHrvOpen(false);
    setSettingsOpen(false);
    if (v === "plan" && plan) setPlanUi({ week: Math.max(0, weekIndexOf(plan, today)), month: weekMonth(today), day: today });
    if (v === "wellness") { setWDay(today); void wellness.refresh(); }
    setView(v);
  };
  const act = {
    onStart: (s: SessionRef) => { setDetail(null); openRef(s, true); },
    onOpen: (s: SessionRef) => {
      setDetail(null);
      if (existing(s.logId)?.status === "done") setLogPage({ id: s.logId, from: view === "plan" ? "Plan" : "Today" });
      else openRef(s);
    },
    planned: { onCancel: setCancelRef, onLog: setLogRef, onMove: setMoveRef },
  };
  const onMissed = (s: SessionRef) => { setMissRef(s); setMissText(""); };

  const logPageLog = logPage ? existing(logPage.id) : null;
  const editLogPage = () => { if (logPage) { setOpen({ id: logPage.id, draft: null }); setLogPage(null); window.scrollTo(0, 0); } };

  if (workout)
    return (
      <>
        <WorkoutScreen key={workout.id} log={workout} saved={!!existing(workout.id)} commit={commit}
          onMinimise={minimise} onLeave={() => { setOpen(null); window.scrollTo(0, 0); }} onNote={() => setFbOpen(true)} />
        <AppNoteSheet open={fbOpen} on={noteOn} onClose={() => setFbOpen(false)} />
      </>
    );

  return (
    <>
      {openLog ? (
        <main><LogScreen key={openLog.id} log={openLog} saved={!!existing(openLog.id)} commit={commit} onBack={leave} /></main>
      ) : view === "today" ? (
        <Today today={today} {...act} onMissed={onMissed} onExtra={() => setExtraOpen(true)} onSettings={() => setSettingsOpen(true)}
          onDetail={(s) => setDetail({ s, from: "Today" })} wellness={wellness.data} onWellness={() => go("wellness")} />
      ) : view === "plan" ? (
        <Plan today={today} ui={planUi} setUi={setPlanUi} onDetail={(s) => setDetail({ s, from: "Plan" })} />
      ) : view === "progress" ? (
        <Progress today={today} onLift={setLiftPage} onStation={setStationPage} />
      ) : view === "wellness" ? (
        <Wellness w={wellness.data} today={today} day={wDay} setDay={setWDay} onHrv={() => setHrvOpen(true)} />
      ) : (
        <LogList today={today} onOpen={(id) => viewLog(id, "Log")} />
      )}
      {detail && !openLog && (
        <SessionDetail s={detail.s} from={detail.from} today={today} {...act} onBack={() => setDetail(null)} />
      )}
      {logPageLog && !openLog && (logPageLog.kind === "run"
        ? <LoggedRun l={logPageLog} from={logPage!.from} onBack={() => setLogPage(null)} onEdit={editLogPage} />
        : <LoggedSession l={logPageLog} from={logPage!.from} onBack={() => setLogPage(null)} onEdit={editLogPage} />)}
      {stationPage && !openLog && <StationHistory row={stationPage} onBack={() => setStationPage(null)} />}
      {hrvOpen && wellness.data && !openLog && <HrvDetail w={wellness.data} day={wDay} today={today} onBack={() => setHrvOpen(false)} />}
      {settingsOpen && !openLog && <Settings onBack={() => setSettingsOpen(false)} />}
      {liftPage && !openLog && <ExerciseHistory templateId={liftPage} today={today} onBack={() => setLiftPage(null)} />}

      {live && <LiveBar log={live} onOpen={() => { setOpen({ id: live.id, draft: null }); window.scrollTo(0, 0); }} />}
      <nav className="tabs2">
        {TABS.map((t) => (
          <button key={t.v} aria-current={!openLog && view === t.v ? "page" : undefined} onClick={() => go(t.v)}>
            <Icon name={t.icon} size={22} />{t.label}
          </button>
        ))}
      </nav>

      <Sheet2 open={!!missRef} onClose={() => setMissRef(null)} label="Mark as missed">
        <div className="sh-head"><h2 className="sh-title">Mark as missed</h2><span className="sh-sub">The coach sees it on Sunday. Why? (optional)</span></div>
        <textarea className="ta" aria-label="Reason" value={missText} onChange={(e) => setMissText(e.target.value)} />
        <div className="sh-btns">
          <button className="btn-2" onClick={() => setMissRef(null)}>CANCEL</button>
          <button className="btn-1" onClick={() => {
            if (missRef) save(markMissed(missRef, existing(missRef.logId), missText.trim(), nowIso()));
            setMissRef(null);
          }}>MARK MISSED</button>
        </div>
      </Sheet2>

      <CancelSheet s={cancelRef} onClose={() => setCancelRef(null)} />
      <StravaSheet s={logRef} onClose={() => setLogRef(null)}
        onLogged={(l) => { setLogRef(null); setDetail(null); setLogPage({ id: l.id, from: view === "plan" ? "Plan" : "Today" }); }}
        onManual={(s) => { setLogRef(null); setDetail(null); openRef(s); }} />
      <MoveSheet s={moveRef} today={today} onClose={() => setMoveRef(null)} />

      <ExtraSheet open={extraOpen} onClose={() => setExtraOpen(false)} onStart={startExtra} />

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
