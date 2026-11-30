import { useEffect, useMemo, useState } from "react";
import { dayLabel, fmtHMS } from "../lib/dates";
import { buildLastIndex } from "../lib/history";
import { discardLog, finishLog, newPlannedLog, patchLog, workoutSeconds } from "../lib/logs";
import { findPlanned } from "../lib/plan";
import { keepAwake, useNow } from "../lib/timers";
import type { RunWorkout, SessionLog } from "../lib/types";
import HyroxLog from "../components/HyroxLog";
import RunLog from "../components/RunLog";
import StrengthLog from "../components/StrengthLog";
import { Rpe, Sheet, SyncDot } from "../components/ui";
import { useApp } from "../state/AppState";
import { useTimers } from "../state/Timers";

const nowIso = () => new Date().toISOString();

/** Whole-workout clock, sticky at the top. Computed from started_at, so it is right after the phone
 *  was locked or the app was in the background. Stops at Finish (shows the saved duration). */
function WorkoutClock({ log, onBack }: { log: SessionLog; onBack: () => void }) {
  const running = log.status === "in_progress" && !!log.started_at;
  const now = useNow(running, 1000);
  const secs = log.status === "done" ? (log.payload.duration_seconds ?? workoutSeconds(log)) : workoutSeconds(log, now);
  return (
    <div className={`clock ${running ? "" : "stopped"}`}>
      <button onClick={onBack}>‹ Back</button>
      <span className="t" role="timer" aria-label="Workout time">{secs == null ? "0:00" : fmtHMS(secs)}</span>
      <SyncDot />
    </div>
  );
}

export default function LogScreen({ log, saved, commit, onBack }: {
  log: SessionLog; saved: boolean; commit: (l: SessionLog) => void; onBack: () => void;
}) {
  const { plan, logs } = useApp();
  const { clearAll } = useTimers();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const last = useMemo(() => buildLastIndex(logs, log.id), [logs, log.id]);
  const planned = plan && log.planned_session_id ? findPlanned(plan, log.planned_session_id) : null;
  const done = log.status === "done";

  useEffect(() => {
    void keepAwake(true);
    const again = () => { if (document.visibilityState === "visible") void keepAwake(true); };
    document.addEventListener("visibilitychange", again);
    return () => { document.removeEventListener("visibilitychange", again); void keepAwake(false); };
  }, []);

  const leave = () => { clearAll(); onBack(); };

  return (
    <>
      {log.kind === "run" || log.status === "missed"
        ? <div className="top"><button onClick={onBack}>‹ Back</button><SyncDot /></div>
        : <WorkoutClock log={log} onBack={onBack} />}
      <h1>{log.title}</h1>
      <div className="mute">{dayLabel(log.date)}{done ? " · done" : log.status === "missed" ? " · missed" : ""}{log.source === "hevy" ? " · from Hevy" : ""}</div>
      {planned?.notes && log.kind !== "run" && <div className="note">{planned.notes}</div>}

      {log.status === "missed" ? (
        <div className="card">
          <b>Marked as missed.</b> <span className="mute">The coach sees it on Sunday.</span>
          {planned && (
            <div className="row">
              <button onClick={() => commit({ ...newPlannedLog(
                { id: planned.id, date: log.date, kind: log.kind, title: log.title, time: null, planned, logId: log.id }, last, nowIso()),
              })}>I did it after all: log it</button>
            </div>
          )}
        </div>
      ) : log.kind === "strength" ? (
        <StrengthLog log={log} last={last} commit={commit} />
      ) : log.kind === "hyrox" ? (
        <HyroxLog log={log} commit={commit} />
      ) : (
        <RunLog log={log} run={(planned as RunWorkout | null) ?? null} commit={commit} />
      )}

      <div className="card">
        <b>How did it go?</b>
        <div className="mute" style={{ margin: "4px 0 8px" }}>Session RPE (1 easy – 10 max)</div>
        <Rpe value={log.rpe} onPick={(n) => commit(patchLog(log, { rpe: n }, nowIso()))} />
        <textarea aria-label="Notes for the coach" value={log.notes} style={{ marginTop: 10 }}
          placeholder="Notes for the coach (pain, swaps, how it felt)"
          onChange={(e) => commit(patchLog(log, { notes: e.target.value }, nowIso()))} />
        <label className="toggle">
          <input type="checkbox" checked={log.flag_for_coach}
            onChange={(e) => commit(patchLog(log, { flag_for_coach: e.target.checked }, nowIso()))} />
          Flag for the Sunday coach run
        </label>
        {log.status !== "missed" && (
          <div className="row">
            <button className="btn" onClick={() => { commit(finishLog(log, nowIso())); leave(); }}>{done ? "Save changes" : "Finish session"}</button>
          </div>
        )}
        <div className="row">
          <button className="mini" onClick={() => (saved ? setConfirmDiscard(true) : leave())}>Discard log</button>
        </div>
      </div>

      <Sheet open={confirmDiscard} onClose={() => setConfirmDiscard(false)}>
        <b>Discard this log?</b>
        <p className="mute">Everything entered for this session is deleted.</p>
        <div className="row">
          <button onClick={() => setConfirmDiscard(false)}>Keep</button>
          <button className="btn" onClick={() => { commit(discardLog(log, nowIso())); setConfirmDiscard(false); leave(); }}>Discard</button>
        </div>
      </Sheet>
    </>
  );
}
