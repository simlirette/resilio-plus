import { useState } from "react";
import { exerciseTitles, lastText } from "../lib/history";
import { addExercise, addSet, removeExercise, removeSet, stopSetTimer, toggleSet, updateSet } from "../lib/logs";
import { exerciseTarget } from "../lib/plan";
import type { LastIndex, SessionLog } from "../lib/types";
import { useTimers } from "../state/Timers";
import { NumInput, StopwatchButton } from "./ui";

const nowIso = () => new Date().toISOString();

export default function StrengthLog({ log, last, commit }: {
  log: SessionLog; last: LastIndex; commit: (l: SessionLog) => void;
}) {
  const { sw, startSw, stopSw, startRest } = useTimers();
  const [newEx, setNewEx] = useState("");
  const exercises = log.payload.exercises ?? [];
  const titles = exerciseTitles(last);

  const toggleSw = (ei: number, si: number) => {
    const key = `s:${log.id}:${ei}:${si}`;
    if (sw?.key === key) {
      const r = stopSetTimer(log, ei, si, stopSw(), nowIso());
      commit(r.log);
      startRest(r.rest);
    } else startSw(key);
  };

  return (
    <>
      {exercises.map((e, ei) => {
        let n = 0;
        return (
          <div className="card" key={`${ei}-${e.template_id ?? e.title}`}>
            <div className="top">
              <h3>{e.title}</h3>
              <button className="mini" aria-label={`Remove ${e.title}`} onClick={() => commit(removeExercise(log, ei, nowIso()))}>✕</button>
            </div>
            {e.target && <div className="tgt">{exerciseTarget(e.target)}</div>}
            <div className="last">{lastText(e.template_id ? last[e.template_id] : undefined)}</div>
            {e.target?.notes && <div className="note">{e.target.notes}</div>}
            <div className="sets">
              <span className="h">Set</span><span className="h">kg</span><span className="h">Reps</span><span className="h">Time</span><span className="h" />
              {e.sets.map((x, si) => {
                const label = x.type === "warmup" ? "W" : String(++n);
                const key = `s:${log.id}:${ei}:${si}`;
                return (
                  <div key={si} style={{ display: "contents" }} className={x.done ? "done-row" : ""}>
                    <span className="i">{label}</span>
                    <NumInput label={`Set ${label} kg`} value={x.weight_kg} placeholder={x.ph?.weight_kg}
                      onCommit={(v) => commit(updateSet(log, ei, si, { weight_kg: v }, nowIso()))} />
                    <NumInput label={`Set ${label} reps`} decimal={false} value={x.reps} placeholder={x.ph?.reps}
                      onCommit={(v) => commit(updateSet(log, ei, si, { reps: v }, nowIso()))} />
                    <StopwatchButton label={`Set ${label} stopwatch`} running={sw?.key === key} t0={sw?.key === key ? sw.t0 : null}
                      recorded={x.duration_seconds} target={x.ph?.duration_seconds} onToggle={() => toggleSw(ei, si)} />
                    <button className={`ck ${x.done ? "on" : ""}`} aria-label={`Set ${label} done`} aria-pressed={x.done}
                      onClick={() => { const r = toggleSet(log, ei, si, nowIso()); commit(r.log); startRest(r.rest); }}>✓</button>
                  </div>
                );
              })}
            </div>
            <div className="row">
              <button className="mini" onClick={() => commit(addSet(log, ei, nowIso()))}>+ Set</button>
              <button className="mini" disabled={!e.sets.length} onClick={() => commit(removeSet(log, ei, nowIso()))}>− Set</button>
            </div>
          </div>
        );
      })}
      <div className="card">
        <input list="exlist" value={newEx} onChange={(ev) => setNewEx(ev.target.value)} placeholder="Add an exercise (name)"
          aria-label="Exercise name" style={{ textAlign: "left" }} />
        <datalist id="exlist">{titles.map((t) => <option key={t} value={t} />)}</datalist>
        <div className="row">
          <button disabled={!newEx.trim()} onClick={() => { commit(addExercise(log, newEx, last, nowIso())); setNewEx(""); }}>+ Add exercise</button>
        </div>
      </div>
    </>
  );
}
