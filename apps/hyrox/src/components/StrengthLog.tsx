import { useState } from "react";
import { fmtS } from "../lib/dates";
import { exerciseTitles, lastText } from "../lib/history";
import {
  addExercise, addSet, exerciseBlocks, kgPlaceholder, removeExercise, removeSet, stopSetTimer, undoSet, updateSet,
} from "../lib/logs";
import { exerciseTarget } from "../lib/plan";
import { useNow } from "../lib/timers";
import type { LastIndex, LogSet, Section, SessionLog } from "../lib/types";
import { useTimers } from "../state/Timers";
import { NumInput, Sheet } from "./ui";

const nowIso = () => new Date().toISOString();

/** One control per set: ▶ (planned time) → ■ running time → final time (done). */
function SetButton({ x, running, t0, label, onTap }: {
  x: LogSet; running: boolean; t0: number | null; label: string; onTap: () => void;
}) {
  const now = useNow(running);
  const text = running && t0 ? `■ ${fmtS((now - t0) / 1000)}`
    : x.done ? (x.duration_seconds ? fmtS(x.duration_seconds) : "Done")
    : `▶${x.ph?.duration_seconds ? ` ${fmtS(x.ph.duration_seconds)}` : ""}`;
  const state = running ? "running" : x.done ? "done" : "not started";
  return (
    <button className={`sw ${running ? "run" : ""} ${x.done ? "on" : ""}`} onClick={onTap} aria-label={`${label} timer, ${state}`}>
      {text}
    </button>
  );
}

function AddExercise({ section, onAdd }: { section: Section; onAdd: (title: string, section: Section) => void }) {
  const [name, setName] = useState("");
  return (
    <div className="card">
      <input list="exlist" value={name} onChange={(ev) => setName(ev.target.value)} placeholder="Exercise name"
        aria-label={`Exercise name (${section})`} style={{ textAlign: "left" }} />
      <div className="row">
        <button disabled={!name.trim()} onClick={() => { onAdd(name, section); setName(""); }}>+ Add exercise</button>
      </div>
    </div>
  );
}

export default function StrengthLog({ log, last, commit }: {
  log: SessionLog; last: LastIndex; commit: (l: SessionLog) => void;
}) {
  const { sw, startSw, stopSw, startRest } = useTimers();
  const [undo, setUndo] = useState<{ ei: number; si: number } | null>(null);
  const exercises = log.payload.exercises ?? [];

  const tap = (ei: number, si: number) => {
    const key = `s:${log.id}:${ei}:${si}`;
    const x = exercises[ei].sets[si];
    if (sw?.key === key) {
      const r = stopSetTimer(log, ei, si, stopSw(), nowIso());
      commit(r.log);
      startRest(r.rest);
    } else if (x.done) setUndo({ ei, si });
    else startSw(key);
  };

  return (
    <>
      <datalist id="exlist">{exerciseTitles(last).map((t) => <option key={t} value={t} />)}</datalist>
      {exerciseBlocks(log).map((b) => (
        <section key={b.section} aria-label={b.label}>
          <h2>{b.label}</h2>
          {b.items.map(({ e, ei }) => {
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
                  <span className="h">Set</span><span className="h">kg</span><span className="h">Reps</span><span className="h">Go</span>
                  {e.sets.map((x, si) => {
                    const label = x.type === "warmup" ? "W" : String(++n);
                    const key = `s:${log.id}:${ei}:${si}`;
                    const running = sw?.key === key;
                    return (
                      <div key={si} style={{ display: "contents" }}>
                        <span className="i">{label}</span>
                        <NumInput label={`${e.title} set ${label} kg`} value={x.weight_kg} placeholder={kgPlaceholder(x)}
                          className={x.done ? "done-row" : ""} onCommit={(v) => commit(updateSet(log, ei, si, { weight_kg: v }, nowIso()))} />
                        <NumInput label={`${e.title} set ${label} reps`} decimal={false} value={x.reps} placeholder={x.ph?.reps}
                          className={x.done ? "done-row" : ""} onCommit={(v) => commit(updateSet(log, ei, si, { reps: v }, nowIso()))} />
                        <SetButton x={x} running={running} t0={running ? sw!.t0 : null} label={`${e.title} set ${label}`} onTap={() => tap(ei, si)} />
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
          <AddExercise section={b.section} onAdd={(t, s) => commit(addExercise(log, t, last, nowIso(), s))} />
        </section>
      ))}

      <Sheet open={!!undo} onClose={() => setUndo(null)}>
        <b>Undo this set?</b>
        <p className="mute">It goes back to ▶ and its time is cleared. What you typed stays.</p>
        <div className="row">
          <button onClick={() => setUndo(null)}>Keep</button>
          <button className="btn" onClick={() => { if (undo) commit(undoSet(log, undo.ei, undo.si, nowIso())); setUndo(null); }}>Undo set</button>
        </div>
      </Sheet>
    </>
  );
}
