import { useEffect, useState } from "react";
import { exerciseTitles, lastText } from "../lib/history";
import {
  addExercise, addSet, exerciseBlocks, kgPlaceholder, removeExercise, removeSet, stopSetTimer, undoSet, updateSet,
} from "../lib/logs";
import { currentExercise, doneSummary, exerciseDone, firstOpenSet, sectionProgress, upcomingText } from "../lib/logview";
import { exerciseTarget } from "../lib/plan";
import type { LastIndex, LogExercise, Section, SessionLog } from "../lib/types";
import { useTimers } from "../state/Timers";
import { CoachNote, NumInput, Sheet, TimerButton } from "./ui";

const nowIso = () => new Date().toISOString();

function AddExercise({ section, onAdd }: { section: Section; onAdd: (title: string, section: Section) => void }) {
  const [name, setName] = useState("");
  return (
    <div className="add">
      <input list="exlist" value={name} onChange={(ev) => setName(ev.target.value)} placeholder="Add an exercise"
        aria-label={`Exercise name (${section})`} />
      <button className="mini" disabled={!name.trim()} onClick={() => { onAdd(name, section); setName(""); }}>+ Add exercise</button>
    </div>
  );
}

/** Done or upcoming exercise, one line: "Goblet Squat · 25 kg × 8, 8 ✓" / "Swing · 2×12–16". Tap opens it. */
export function Folded({ title, text, done, onOpen }: { title: string; text: string; done: boolean; onOpen: () => void }) {
  return (
    <div className={`ex ${done ? "done" : ""}`}>
      <h3 className="ex-h">
        <button className="ex-fold" aria-expanded={false} onClick={onOpen}>
          <span className="t">{title}</span>
          {text && <span className="s">· {text}</span>}
          {done && <span className="ck" aria-label="done">✓</span>}
        </button>
      </h3>
    </div>
  );
}

/** The workout, one exercise open at a time: the current one (first with an unfinished set) unless
 *  another was tapped. Finishing the current exercise moves on to the next. */
export default function StrengthLog({ log, last, commit }: {
  log: SessionLog; last: LastIndex; commit: (l: SessionLog) => void;
}) {
  const { sw, cue, startSw, stopSw, startRest } = useTimers();
  const [undo, setUndo] = useState<{ ei: number; si: number } | null>(null);
  const exercises = log.payload.exercises ?? [];
  const cur = currentExercise(log);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [cur]);
  const openEi = picked != null && picked < exercises.length ? picked : cur;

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

  const open = (e: LogExercise, ei: number) => {
    let n = 0;
    const next = firstOpenSet(e);
    return (
      <div className="ex ex-open" key={`${ei}-${e.template_id ?? e.title}`}>
        <div className="top">
          <h3>{e.title}</h3>
          <button className="ex-x" aria-label={`Remove ${e.title}`} onClick={() => { setPicked(null); commit(removeExercise(log, ei, nowIso())); }}>✕</button>
        </div>
        {e.target && <div className="tgt">{exerciseTarget(e.target)}</div>}
        <div className="last">{lastText(e.template_id ? last[e.template_id] : undefined)}</div>
        {e.target?.notes && <CoachNote text={e.target.notes} />}
        <div className="setgrid">
          <div className="set head" aria-hidden="true">
            <span className="label">Set</span><span className="label">kg</span><span className="label">Reps</span><span className="label">Go</span>
          </div>
          {e.sets.map((x, si) => {
            const label = x.type === "warmup" ? "W" : String(++n);
            const key = `s:${log.id}:${ei}:${si}`;
            const running = sw?.key === key;
            const isNext = si === next && !sw;
            return (
              <div key={si} className={`set ${running || isNext ? "cur" : ""} ${x.done ? "done" : ""}`}>
                <span className="n">{label}</span>
                <NumInput label={`${e.title} set ${label} kg`} value={x.weight_kg} placeholder={kgPlaceholder(x)}
                  onCommit={(v) => commit(updateSet(log, ei, si, { weight_kg: v }, nowIso()))} />
                <NumInput label={`${e.title} set ${label} reps`} decimal={false} value={x.reps} placeholder={x.ph?.reps}
                  onCommit={(v) => commit(updateSet(log, ei, si, { reps: v }, nowIso()))} />
                <TimerButton done={x.done} recorded={x.duration_seconds} planned={x.ph?.duration_seconds} running={running}
                  t0={running ? sw!.t0 : null} next={isNext} pulse={isNext && cue} label={`${e.title} set ${label}`}
                  onTap={() => tap(ei, si)} />
              </div>
            );
          })}
        </div>
        <div className="setops">
          <button className="mini quiet" onClick={() => commit(addSet(log, ei, nowIso()))}>+ Set</button>
          <button className="mini quiet" disabled={!e.sets.length} onClick={() => commit(removeSet(log, ei, nowIso()))}>− Set</button>
        </div>
      </div>
    );
  };

  return (
    <>
      <datalist id="exlist">{exerciseTitles(last).map((t) => <option key={t} value={t} />)}</datalist>
      {exerciseBlocks(log).map((b) => {
        const p = sectionProgress(b.items);
        return (
          <section key={b.section} aria-label={b.label}>
            <div className="sec">
              <h2>{b.label}</h2>
              {p.total > 0 && <span className="label sec-n">{p.done} / {p.total} exercise{p.total === 1 ? "" : "s"}</span>}
            </div>
            {b.items.map(({ e, ei }) => ei === openEi ? open(e, ei) : (
              <Folded key={`${ei}-${e.template_id ?? e.title}`} title={e.title} done={exerciseDone(e)}
                text={exerciseDone(e) ? doneSummary(e) : upcomingText(e)} onOpen={() => setPicked(ei)} />
            ))}
            <AddExercise section={b.section} onAdd={(t, s) => { commit(addExercise(log, t, last, nowIso(), s)); setPicked(exercises.length); }} />
          </section>
        );
      })}

      <Sheet open={!!undo} onClose={() => setUndo(null)}>
        <b>Undo this set?</b>
        <p className="mute">It goes back to ▶ and its time is cleared. What you typed stays.</p>
        <div className="row">
          <button onClick={() => setUndo(null)}>Keep</button>
          <button className="danger" onClick={() => { if (undo) commit(undoSet(log, undo.ei, undo.si, nowIso())); setUndo(null); }}>Undo set</button>
        </div>
      </Sheet>
    </>
  );
}
