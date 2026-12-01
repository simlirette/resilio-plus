// The button under a session on Today (02) and at the bottom of its detail page (03):
// START SESSION, RESUME + clock while it runs, VIEW YOUR LOG once logged. Runs are recorded on the watch
// and get CANCEL · LOG · MOVE until they are done or missed.
import { statusOf } from "../lib/plan";
import { sessionResult } from "../lib/planview";
import type { SessionLog, SessionRef } from "../lib/types";
import { useApp } from "../state/AppState";
import { Icon } from "./Icon";
import { ActionBar, type PlannedActionHandlers } from "./PlannedActions";
import { useWorkoutClock } from "./workout/WorkoutScreen";

function Resume({ log, onTap }: { log: SessionLog; onTap: () => void }) {
  const clock = useWorkoutClock(log);
  return <button className="btn-start resume" onClick={onTap}>RESUME · {clock.text}</button>;
}

export interface ActionHandlers {
  onStart: (s: SessionRef) => void; // creates the log, opens the workout
  onOpen: (s: SessionRef) => void; // opens the existing log (or the run form)
  onMissed?: (s: SessionRef) => void;
  /** CANCEL · LOG · MOVE (runs only for now). */
  planned?: PlannedActionHandlers;
}

export default function SessionAction({ s, today, onStart, onOpen, onMissed, planned }: { s: SessionRef; today: string } & ActionHandlers) {
  const { logs } = useApp();
  const st = statusOf(s, logs, today);
  const log = logs[s.logId] && !logs[s.logId].deleted ? logs[s.logId] : null;
  const missed = onMissed && st !== "done" && st !== "missed"
    ? <button className="quiet-link" onClick={() => onMissed(s)}>Mark as missed</button> : null;

  if (st === "done" || st === "missed") {
    const res = sessionResult(s, logs);
    const text = ["VIEW YOUR LOG", res?.toUpperCase(), log?.rpe ? `RPE ${log.rpe}` : ""].filter(Boolean).join(" · ");
    return (
      <>
        {st === "missed" && log?.notes && <p className="missed-line"><b>Missed</b> · {log.notes}</p>}
        <button className="btn-start view" onClick={() => onOpen(s)}>{text}</button>
      </>
    );
  }
  if (st === "in_progress" && log && s.kind !== "run") return <><Resume log={log} onTap={() => onOpen(s)} />{missed}</>;
  if (s.kind === "run")
    return (
      <>
        <div className="watch-line"><Icon name="watch" size={20} color="var(--text-3)" /><span>Record it on your Forerunner.</span></div>
        {planned ? <ActionBar s={s} {...planned} /> : <><button className="btn-start view" onClick={() => onOpen(s)}>LOG RUN</button>{missed}</>}
      </>
    );
  return (
    <>
      <button className="btn-start" onClick={() => onStart(s)}><Icon name="start" size={18} color="var(--on-accent)" />START SESSION</button>
      {missed}
    </>
  );
}
