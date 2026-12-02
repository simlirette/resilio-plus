// 01 workout-lifting: sections, one exercise open (the current one, or the one tapped), done ones folded
// to one line, upcoming ones as one-line previews. Sets grid SET · KG · REPS · COMPLETE (✓); band work has no
// KG column. Only an exercise planned by duration (Air Bike 4:00) keeps the ▶ / ■ set timer.
import { useEffect, useMemo, useState } from "react";
import { exerciseTitles } from "../../lib/history";
import {
  addExercise, addSet, completeSet, exerciseBlocks, isBand, isTimed, kgPlaceholder, removeExercise, removeSet, undoSet, updateSet,
} from "../../lib/logs";
import type { LastIndex, LogExercise, SessionLog } from "../../lib/types";
import {
  currentExercise, currentSet, doneSummary, lastLine, nextAfterSet, plannedMeta, sectionStats, setLabel, targetLine,
} from "../../lib/workout";
import { earlierSets, isPr, priorSets } from "../../lib/pr";
import { useApp } from "../../state/AppState";
import { useTimers } from "../../state/Timers";
import { Icon } from "../Icon";
import { NumInput } from "../ui";
import { AddForm, CoachNote, CompleteButton, ConfirmSheet, SectionHead, TimerButton, Title, type TimerState } from "./parts";

const nowIso = () => new Date().toISOString();
const setKey = (id: string, ei: number, si: number) => `s:${id}:${ei}:${si}`;

function ExerciseCard({ log, ei, last, commit, onUndo, onRemove }: {
  log: SessionLog; ei: number; last: LastIndex; commit: (l: SessionLog) => void; onUndo: (si: number) => void; onRemove: () => void;
}) {
  const { sw, startSw, stopSw, startRest } = useTimers();
  const e = log.payload.exercises![ei];
  const { logs } = useApp();
  const history = useMemo(() => priorSets(logs, e.template_id, log.id), [logs, e.template_id, log.id]);
  const runningSi = e.sets.findIndex((_, si) => sw?.key === setKey(log.id, ei, si));
  const cur = runningSi >= 0 ? runningSi : currentSet(e);
  const band = isBand(e), timed = isTimed(e);
  const prev = lastLine(e.template_id ? last[e.template_id] : undefined, band);
  const note = e.target?.notes ?? e.notes;

  const done = (si: number, seconds: number | null) => {
    const r = completeSet(log, ei, si, nowIso(), seconds);
    commit(r.log);
    startRest(r.rest, nextAfterSet(r.log, ei));
  };
  const tap = (si: number) => {
    if (si === runningSi) done(si, stopSw());
    else if (e.sets[si].done) onUndo(si);
    else if (timed) startSw(setKey(log.id, ei, si));
    else done(si, null);
  };

  return (
    <div className="ex-card">
      <CoachNote note={note}>
        <h3 className="ex-name"><Title title={e.title} /></h3>
        <span className="ex-target">{targetLine(e)}</span>
        {prev && <span className="ex-last">{prev}</span>}
      </CoachNote>
      <div className={`sgrid ${band ? "band" : ""}`}>
        <span className="h">SET</span>{!band && <span className="h">KG</span>}<span className="h">REPS</span>
        <span className="h">{timed ? "TIME" : "COMPLETE"}</span>
        {e.sets.map((x, si) => {
          const lab = setLabel(e, si);
          const name = `${e.title} ${lab === "W" ? "warm-up set" : `set ${lab}`}`;
          const st: TimerState = si === runningSi ? "running" : x.done ? "done" : si === cur ? "ready" : "idle";
          const look = si === cur ? "cur" : x.done ? "done" : "";
          return (
            <div key={si} style={{ display: "contents" }}>
              <span className={`n ${si === cur ? "cur" : ""}`}>{lab}{!band && !timed && isPr(x, history, earlierSets(e.sets, si)) && <b className="pr" aria-label="New personal record">PR</b>}</span>
              {!band && <NumInput label={`${name} kg`} className={`sin ${look}`} value={x.weight_kg} placeholder={kgPlaceholder(x)}
                onCommit={(v) => commit(updateSet(log, ei, si, { weight_kg: v }, nowIso()))} />}
              <NumInput label={`${name} reps`} className={`sin ${look}`} decimal={false} value={x.reps} placeholder={x.ph?.reps}
                onCommit={(v) => commit(updateSet(log, ei, si, { reps: v }, nowIso()))} />
              {timed ? <TimerButton state={st} seconds={x.duration_seconds} label={name} onTap={() => tap(si)} />
                : <CompleteButton done={x.done} current={si === cur} label={name} onTap={() => tap(si)} />}
            </div>
          );
        })}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="dashed" style={{ flex: 1 }} onClick={() => commit(addSet(log, ei, nowIso()))}>+ Add set</button>
        <button className="dashed" disabled={!e.sets.length} aria-label={`Remove the last set of ${e.title}`}
          onClick={() => commit(removeSet(log, ei, nowIso()))}>− Set</button>
        <button className="dashed" aria-label={`Remove ${e.title}`} onClick={onRemove}>✕</button>
      </div>
    </div>
  );
}

function Row({ e, onOpen }: { e: LogExercise; onOpen: () => void }) {
  const done = e.sets.length > 0 && e.sets.every((s) => s.done);
  const started = e.sets.some((s) => s.done);
  if (done || started)
    return (
      <button className="wrow done" onClick={onOpen}>
        <span><span className="nm"><Title title={e.title} /></span> · {doneSummary(e)}</span>
        {done && <Icon name="check" size={18} color="var(--accent)" label="Done" />}
      </button>
    );
  return (
    <button className="wrow next" onClick={onOpen}>
      <span className="nm"><Title title={e.title} /></span><span className="meta">{plannedMeta(e)}</span>
    </button>
  );
}

export default function LiftingWorkout({ log, last, commit }: { log: SessionLog; last: LastIndex; commit: (l: SessionLog) => void }) {
  const cur = currentExercise(log);
  const count = log.payload.exercises?.length ?? 0;
  // One exercise open: the one tapped, else the current one. Back to the current one when it moves on.
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [cur, count]);
  const open = picked ?? cur;
  const [undo, setUndo] = useState<{ ei: number; si: number } | null>(null);
  const [remove, setRemove] = useState<number | null>(null);

  return (
    <>
      <datalist id="exlist">{exerciseTitles(last).map((t) => <option key={t} value={t} />)}</datalist>
      {exerciseBlocks(log).map((b) => {
        const st = sectionStats(log, b.items.map((x) => x.ei));
        return (
          <section className="sec" key={b.section} aria-label={b.label}>
            <SectionHead title={b.label} count={st.total ? `${st.done} / ${st.total}` : undefined} />
            {b.items.map(({ e, ei }) => ei === open
              ? <ExerciseCard key={`${ei}-${e.title}`} log={log} ei={ei} last={last} commit={commit} onUndo={(si) => setUndo({ ei, si })}
                onRemove={() => setRemove(ei)} />
              : <Row key={`${ei}-${e.title}`} e={e} onOpen={() => setPicked(ei)} />)}
            <AddForm text="+ Add exercise" label={`Exercise name (${b.section})`} list="exlist"
              onAdd={(t) => commit(addExercise(log, t, last, nowIso(), b.section))} />
          </section>
        );
      })}
      <ConfirmSheet open={!!undo} title="Undo this set?"
        sub={undo && isTimed(log.payload.exercises![undo.ei]) ? "It goes back to ▶ and its time is cleared. What you typed stays."
          : "It goes back to not done. What you typed stays."}
        no="KEEP" yes="UNDO SET" onNo={() => setUndo(null)}
        onYes={() => { if (undo) commit(undoSet(log, undo.ei, undo.si, nowIso())); setUndo(null); }} />
      <ConfirmSheet open={remove != null} title="Remove this exercise?"
        sub={`${remove != null ? log.payload.exercises?.[remove]?.title ?? "It" : "It"} and its sets are taken out of this session.`}
        no="KEEP" yes="REMOVE" onNo={() => setRemove(null)}
        onYes={() => { if (remove != null) commit(removeExercise(log, remove, nowIso())); setRemove(null); }} />
    </>
  );
}
