// Workout in progress, full screen, no tab bar (01 lifting, 07 HYROX). Sticky top bar: ⌄ minimise,
// session name + workout clock, ✎ app note, FINISH; progress bar. Rest bar at the bottom.
import { useMemo, useState } from "react";
import { fmtS } from "../../lib/dates";
import { buildLastIndex } from "../../lib/history";
import { discardLog, finishLog, workoutSeconds } from "../../lib/logs";
import { useNow } from "../../lib/timers";
import type { SessionLog } from "../../lib/types";
import { findPlanned } from "../../lib/plan";
import { hyroxProgress, strengthProgress } from "../../lib/workout";
import { useApp } from "../../state/AppState";
import { useTimers } from "../../state/Timers";
import { Icon } from "../Icon";
import FinishSheet from "./FinishSheet";
import HyroxWorkout from "./HyroxWorkout";
import LiftingWorkout from "./LiftingWorkout";
import { ConfirmSheet, RestBar2, SessionNote } from "./parts";

const nowIso = () => new Date().toISOString();

/** Computed from started_at, so it is right after the phone was locked. Stopped at Finish. */
export function useWorkoutClock(log: SessionLog): { text: string; running: boolean } {
  const running = log.status === "in_progress" && !!log.started_at;
  const now = useNow(running, 1000);
  const secs = log.status === "done" ? (log.payload.duration_seconds ?? workoutSeconds(log)) : workoutSeconds(log, now);
  return { text: fmtS(secs ?? 0), running };
}

export default function WorkoutScreen({ log, saved, commit, onMinimise, onLeave, onNote }: {
  log: SessionLog; saved: boolean; commit: (l: SessionLog) => void;
  onMinimise: () => void; onLeave: () => void; onNote: () => void;
}) {
  const { logs, plan } = useApp();
  const planned = plan && log.planned_session_id ? findPlanned(plan, log.planned_session_id) : null;
  const { clearAll } = useTimers();
  const last = useMemo(() => buildLastIndex(logs, log.id), [logs, log.id]);
  const clock = useWorkoutClock(log);
  const [finish, setFinish] = useState(false);
  const [discard, setDiscard] = useState(false);
  const p = log.kind === "hyrox" ? hyroxProgress(log) : strengthProgress(log);
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  const end = () => { clearAll(); onLeave(); };

  return (
    <div className="wk">
      <header className="wk-top">
        <div className="wk-top-row">
          <button className="icon-btn" aria-label="Minimise workout" onClick={onMinimise}><Icon name="chevron-down" /></button>
          <div className="wk-head">
            <span className="wk-name">{log.title}</span>
            <span className={`wk-clock ${clock.running ? "" : "stopped"}`} role="timer" aria-label="Workout time">{clock.text}</span>
          </div>
          <div>
            <button className="icon-btn" aria-label="Note about the app" onClick={onNote}>✎</button>
            <button className="btn-finish" onClick={() => setFinish(true)}>FINISH</button>
          </div>
        </div>
        <div className="wk-progress">
          <div className="bar"><div className="fill" style={{ width: `${pct}%` }} /></div>
          <span className="count">{p.done} / {p.total}</span>
        </div>
      </header>

      <div className="wk-body">
        <SessionNote note={planned?.notes as string | null | undefined} />
        {log.kind === "hyrox" ? <HyroxWorkout log={log} commit={commit} /> : <LiftingWorkout log={log} last={last} commit={commit} />}
        {saved && <button className="quiet" onClick={() => setDiscard(true)}>Discard this session</button>}
      </div>

      <RestBar2 />
      <FinishSheet open={finish} log={log} commit={commit} onClose={() => setFinish(false)}
        onSave={() => { commit(finishLog(log, nowIso())); setFinish(false); end(); }} />
      <ConfirmSheet open={discard} title="Discard this session?" sub="Everything entered for this session is deleted."
        no="KEEP" yes="DISCARD" onNo={() => setDiscard(false)}
        onYes={() => { commit(discardLog(log, nowIso())); setDiscard(false); end(); }} />
    </div>
  );
}
