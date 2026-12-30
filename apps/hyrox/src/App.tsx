import { useEffect, useMemo, useState } from "react";
import { nameIndex } from "./lib/bank";
import { addDays, parseIso, todayIso } from "./lib/dates";
import { buildLastIndex } from "./lib/history";
import { extraRef, markMissed, newExtraLog, newPlannedLog, newSelfPlan, startPlanned, type ExtraKind } from "./lib/logs";
import { fromTemplate, logToTemplate, newTemplate, templateAsLog } from "./lib/templates";
import { weekIndexOf } from "./lib/plan";
import { signinPage } from "./lib/profile";
import { supabaseConfigured } from "./lib/supabase";
import { keepAwake, unlockAudio } from "./lib/timers";
import type { LogMap, SessionLog, SessionRef } from "./lib/types";
import AppNoteSheet from "./components/AppNoteSheet";
import { Icon, type IconName } from "./components/Icon";
import LiveBar from "./components/LiveBar";
import NewSessionSheet from "./components/NewSessionSheet";
import { CancelSheet, MoveSheet, StravaSheet } from "./components/PlannedActions";
import { Sheet2 } from "./components/workout/parts";
import WorkoutScreen from "./components/workout/WorkoutScreen";
import ExerciseHistory from "./screens/ExerciseHistory";
import { LoggedRun, LoggedSession } from "./screens/LoggedSession";
import LogList from "./screens/LogList";
import LogScreen from "./screens/LogScreen";
import Plan, { type PlanUi } from "./screens/Plan";
import Profile from "./screens/Profile";
import Progress from "./screens/Progress";
import SessionDetail from "./screens/SessionDetail";
import StationHistory from "./screens/StationHistory";
import type { BoardRow } from "./lib/stations";
import SignIn from "./screens/SignIn";
import Today from "./screens/Today";
import { AppProvider, useApp } from "./state/AppState";
import { TimersProvider, useTimers } from "./state/Timers";
import { useBank } from "./state/useBank";
import { useFitness } from "./state/useFitness";
import { useWellness } from "./state/useWellness";

type View = "today" | "plan" | "history" | "progress" | "profile";
type Open = { id: string; draft: SessionLog | null } | null;

const TABS: { v: View; label: string; icon: IconName }[] = [
  { v: "today", label: "Today", icon: "house" },
  { v: "plan", label: "Plan", icon: "calendar" },
  { v: "history", label: "Log", icon: "lines" },
  { v: "progress", label: "Progress", icon: "bars" },
  { v: "profile", label: "Profile", icon: "person" },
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
  const { plan, logs, save, templates, saveTemplate } = useApp();
  const { stopSw, sw } = useTimers();
  const today = useToday();
  const wellness = useWellness(today);
  const fitness = useFitness(today);
  const bank = useBank();
  const byName = useMemo(() => nameIndex(bank), [bank]);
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
  /** "+ New session": the sheet's first day for PLAN (today, or the day picked on Plan). */
  const [newDay, setNewDay] = useState<string | null>(null);
  /** A saved session open in the editor (the planning screen). */
  const [tplOpen, setTplOpen] = useState<string | null>(null);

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
    // START on a session planned ahead: its targets become the placeholders, it runs from now, today.
    if (cur?.status === "planned" && start) { save(startPlanned(cur, nowIso(), today)); setOpen({ id: cur.id, draft: null }); return; }
    if (cur) { setOpen({ id: s.logId, draft: null }); return; }
    const fresh = newPlannedLog(s, buildLastIndex(logs, s.logId, byName), nowIso());
    if (start && s.kind !== "run") { save(fresh); setOpen({ id: fresh.id, draft: null }); }
    else setOpen({ id: s.logId, draft: { ...fresh, started_at: null } });
  };
  const commit = (l: SessionLog) => {
    const first = open?.draft && l.started_at == null ? { ...l, started_at: nowIso() } : l;
    save(first);
    if (open?.draft) setOpen({ id: l.id, draft: null });
  };
  const openNow = (l: SessionLog) => { save(l); setOpen({ id: l.id, draft: null }); window.scrollTo(0, 0); };
  /** LOG NOW: a run is logged (Strava or by hand), not started; lifting / HYROX start now, empty or from a saved session. */
  const logNow = (kind: ExtraKind, templateId: string | null) => {
    setNewDay(null);
    const id = `x_${crypto.randomUUID()}`;
    if (kind === "run") { setLogRef(extraRef(today, id, "run")); return; }
    const t = templateId && !templates[templateId]?.deleted ? templates[templateId] : null;
    openNow(t ? startPlanned(fromTemplate(t, today, id, nowIso()), nowIso(), today) : newExtraLog(today, id, nowIso(), kind));
  };
  /** PLAN: a copy of the saved session (or an empty one) on that day, opened in the planning screen. */
  const planAhead = (date: string, kind: "strength" | "hyrox", name: string, templateId: string | null) => {
    setNewDay(null);
    const id = `x_${crypto.randomUUID()}`;
    const t = templateId && !templates[templateId]?.deleted ? templates[templateId] : null;
    const l = t ? fromTemplate(t, date, id, nowIso()) : newSelfPlan(date, id, nowIso(), kind, name);
    openNow(t && name.trim() ? { ...l, title: name.trim() } : l);
  };
  const createTemplate = (kind: "strength" | "hyrox", name: string) => {
    setNewDay(null);
    const t = newTemplate(`t_${crypto.randomUUID()}`, kind, name, nowIso());
    saveTemplate(t);
    setTplOpen(t.id);
    window.scrollTo(0, 0);
  };
  const editTemplate = (id: string) => { setNewDay(null); setTplOpen(id); window.scrollTo(0, 0); };
  const tpl = tplOpen && templates[tplOpen] && !templates[tplOpen].deleted ? templates[tplOpen] : null;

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
    if (v === "plan" && plan) setPlanUi({ week: Math.max(0, weekIndexOf(plan, today)), month: weekMonth(today), day: today });
    if (v === "today") void fitness.refresh(); // a birthday or weight just set in Profile shows at once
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

  if (tpl)
    return (
      <WorkoutScreen key={tpl.id} log={templateAsLog(tpl, today)} saved commit={(l) => saveTemplate(logToTemplate(tpl, l, nowIso()))}
        template onMinimise={() => setTplOpen(null)} onLeave={() => { setTplOpen(null); window.scrollTo(0, 0); }} onNote={() => setFbOpen(true)} />
    );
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
        <Today today={today} {...act} onMissed={onMissed} onNew={() => setNewDay(today)}
          onDetail={(s) => setDetail({ s, from: "Today" })} wellness={wellness.data} fitness={fitness.data} bank={bank} />
      ) : view === "plan" ? (
        <Plan today={today} ui={planUi} setUi={setPlanUi} onDetail={(s) => setDetail({ s, from: "Plan" })} onNew={setNewDay} />
      ) : view === "profile" ? (
        <Profile today={today} />
      ) : view === "progress" ? (
        <Progress today={today} onLift={setLiftPage} onStation={setStationPage} />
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

      <NewSessionSheet open={newDay != null} today={today} day={newDay ?? today} onClose={() => setNewDay(null)}
        onNow={logNow} onPlan={planAhead} onCreate={createTemplate} onEdit={editTemplate} />

    </>
  );
}

function Gate() {
  const { phase } = useApp();
  if (phase === "booting") return <main><p className="mute">Loading your plan…</p></main>;
  if (phase === "signed_out") return <SignIn />;
  return <Shell />;
}

/** Where Polar or Strava send the phone after a sign-in (phase 4, part C). Safari may not share the installed app's
 *  login, so this page needs none: it only says what happened. */
function SigninResult({ page }: { page: { title: string; line: string } }) {
  return (
    <main className="signin-result">
      <h1>{page.title}</h1>
      <p>{page.line}</p>
      <a className="btn-2" href="/" onClick={() => window.history.replaceState(null, "", "/")}>CONTINUE HERE</a>
    </main>
  );
}

export default function App() {
  const [signin] = useState(() => signinPage(window.location.search));
  useEffect(() => {
    window.addEventListener("pointerdown", unlockAudio, { passive: true });
    return () => window.removeEventListener("pointerdown", unlockAudio);
  }, []);
  if (signin) return <SigninResult page={signin} />;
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
