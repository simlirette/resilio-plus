import { useMemo, useState } from "react";
import { dayLabel, fmtHMS } from "../lib/dates";
import { buildLastIndex } from "../lib/history";
import { discardLog, finishLog, newPlannedLog, patchLog } from "../lib/logs";
import { logProgress } from "../lib/logview";
import { findPlanned } from "../lib/plan";
import type { RunWorkout, SessionLog } from "../lib/types";
import HyroxLog from "../components/HyroxLog";
import RunLog from "../components/RunLog";
import StrengthLog from "../components/StrengthLog";
import { CoachNote, Rpe, Sheet, SyncDot, useWorkoutSeconds } from "../components/ui";
import { useApp } from "../state/AppState";
import { useTimers } from "../state/Timers";

const nowIso = () => new Date().toISOString();

/** Sticky top bar: ⌄ (minimise), session name, big workout clock, Finish; slim progress underneath. */
function TopBar({ log, onMin, onFinish }: { log: SessionLog; onMin: () => void; onFinish: (() => void) | null }) {
  const timed = log.kind !== "run" && log.status !== "missed";
  const { secs, running } = useWorkoutSeconds(log);
  const p = logProgress(log);
  const done = log.status === "done";
  return (
    <div className={`wk-top ${timed ? "" : "plain"}`}>
      <button className="wk-min" onClick={onMin} aria-label="Minimise workout">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <div>
        <h1>{log.title}</h1>
        {timed && (
          <div className={`wk-clock num ${running ? "" : "stopped"}`} role="timer" aria-label="Workout time">
            {secs == null ? "0:00" : fmtHMS(secs)}
          </div>
        )}
      </div>
      {onFinish ? (
        <button className={`wk-fin ${!done && p.total > 0 && p.done === p.total ? "ready" : ""}`} onClick={onFinish}>
          {done ? "Save" : log.status === "missed" ? "Notes" : "Finish"}
        </button>
      ) : <span />}
      {timed && p.total > 0 && (
        <div className="wk-prog" aria-hidden="true"><div style={{ width: `${(100 * p.done) / p.total}%` }} /></div>
      )}
    </div>
  );
}

export default function LogScreen({ log, saved, commit, onBack, onMin, onNote }: {
  log: SessionLog; saved: boolean; commit: (l: SessionLog) => void; onBack: () => void; onMin: () => void; onNote: () => void;
}) {
  const { plan, logs } = useApp();
  const { clearAll } = useTimers();
  const [finishing, setFinishing] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const last = useMemo(() => buildLastIndex(logs, log.id), [logs, log.id]);
  const planned = plan && log.planned_session_id ? findPlanned(plan, log.planned_session_id) : null;
  const done = log.status === "done";
  const missed = log.status === "missed";

  const leave = () => { clearAll(); onBack(); };

  return (
    <>
      <TopBar log={log} onMin={onMin} onFinish={() => setFinishing(true)} />
      <div className="wk-meta">
        <span className="label">{dayLabel(log.date)}{done ? " · done" : missed ? " · missed" : ""}{log.source === "hevy" ? " · from Hevy" : ""}</span>
        <span className="r"><SyncDot /><button className="wk-note" aria-label="Note about the app" onClick={onNote}>✎</button></span>
      </div>
      {planned?.notes && log.kind !== "run" && <CoachNote text={planned.notes as string} />}

      {missed ? (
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

      <Sheet open={finishing} onClose={() => setFinishing(false)}>
        <b>{missed ? "Notes" : "How did it go?"}</b>
        {!missed && (
          <>
            <div className="label" style={{ margin: "10px 0 8px" }}>Session RPE · 1 easy – 10 max</div>
            <Rpe value={log.rpe} onPick={(n) => commit(patchLog(log, { rpe: n }, nowIso()))} />
          </>
        )}
        <textarea aria-label="Notes for the coach" value={log.notes} style={{ marginTop: 12 }}
          placeholder="Notes for the coach (pain, swaps, how it felt)"
          onChange={(e) => commit(patchLog(log, { notes: e.target.value }, nowIso()))} />
        <label className="toggle">
          <input type="checkbox" checked={log.flag_for_coach}
            onChange={(e) => commit(patchLog(log, { flag_for_coach: e.target.checked }, nowIso()))} />
          Flag for the Sunday coach run
        </label>
        {!missed && (
          <div className="row">
            <button className="btn" onClick={() => { commit(finishLog(log, nowIso())); setFinishing(false); leave(); }}>
              {done ? "Save changes" : "Finish session"}
            </button>
          </div>
        )}
        <div className="row">
          <button className="quiet" onClick={() => setFinishing(false)}>{missed || done ? "Close" : "Keep going"}</button>
          <button className="danger" onClick={() => { setFinishing(false); if (saved) setConfirmDiscard(true); else leave(); }}>Discard log</button>
        </div>
      </Sheet>

      <Sheet open={confirmDiscard} onClose={() => setConfirmDiscard(false)}>
        <b>Discard this log?</b>
        <p className="mute">Everything entered for this session is deleted.</p>
        <div className="row">
          <button onClick={() => setConfirmDiscard(false)}>Keep</button>
          <button className="danger" onClick={() => { commit(discardLog(log, nowIso())); setConfirmDiscard(false); leave(); }}>Discard</button>
        </div>
      </Sheet>
    </>
  );
}
