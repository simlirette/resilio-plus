import { useEffect, useState } from "react";
import { fmtS } from "../lib/dates";
import { addItem, stopItemTimer, undoItem, updateItem } from "../lib/logs";
import { currentItem, itemSummary, roundBlocks } from "../lib/logview";
import type { HyroxItem, SessionLog } from "../lib/types";
import { useTimers } from "../state/Timers";
import { Folded } from "./StrengthLog";
import { CoachNote, NumInput, Sheet, TimerButton } from "./ui";

const nowIso = () => new Date().toISOString();
const STATIONS = ["Run", "SkiErg", "Sled push", "Sled pull", "Burpee broad jumps", "Rowing", "Farmers carry", "Sandbag lunges", "Wall balls"];

/** Extra HYROX session (not planned): pick the stations you do. */
function AddStation({ onAdd }: { onAdd: (label: string) => void }) {
  const [name, setName] = useState("");
  return (
    <div className="add">
      <input list="stations" value={name} onChange={(e) => setName(e.target.value)} placeholder="Station (e.g. Wall balls) or Run"
        aria-label="Station name" />
      <datalist id="stations">{STATIONS.map((t) => <option key={t} value={t} />)}</datalist>
      <button className="mini" disabled={!name.trim()} onClick={() => { onAdd(name); setName(""); }}>+ Add station</button>
    </div>
  );
}

/** Same treatment as the gym log: rounds are the sections, stations the exercises, one timer button each. */
export default function HyroxLog({ log, commit }: { log: SessionLog; commit: (l: SessionLog) => void }) {
  const { sw, cue, startSw, stopSw, startRest } = useTimers();
  const [undo, setUndo] = useState<number | null>(null);
  const items = log.payload.items ?? [];
  const cur = currentItem(log);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [cur]);
  const openI = picked != null && picked < items.length ? picked : cur;

  const tap = (i: number) => {
    const key = `h:${log.id}:${i}`;
    if (sw?.key === key) { const r = stopItemTimer(log, i, stopSw(), nowIso()); commit(r.log); startRest(r.rest); }
    else if (items[i].done) setUndo(i);
    else startSw(key);
  };

  const open = (x: HyroxItem, i: number) => {
    const key = `h:${log.id}:${i}`;
    const running = sw?.key === key;
    const isNext = !x.done && !sw;
    const run = x.segment_type === "run";
    const field = (k: "weight_kg" | "reps" | "distance_meters", name: string, decimal: boolean) => (
      <NumInput label={`${x.label} ${name}`} decimal={decimal} value={x[k]} placeholder={x.ph[k]}
        onCommit={(v) => commit(updateItem(log, i, { [k]: v }, nowIso()))} />
    );
    return (
      <div className="ex ex-open" key={i}>
        <h3>{x.label}</h3>
        {(x.target_text || x.rest_seconds > 0) && (
          <div className="tgt">{[x.target_text, x.rest_seconds ? `rest ${fmtS(x.rest_seconds)}` : ""].filter(Boolean).join(" · ")}</div>
        )}
        {x.notes && x.round === 1 && <CoachNote text={x.notes} />}
        <div className="setgrid">
          <div className={`set hy ${run ? "run" : ""} head`} aria-hidden="true">
            {!run && <><span className="label">kg</span><span className="label">Reps</span></>}
            <span className="label">m</span><span className="label">Go</span>
          </div>
          <div className={`set hy ${run ? "run" : ""} ${running || isNext ? "cur" : ""} ${x.done ? "done" : ""}`}>
            {!run && <>{field("weight_kg", "kg", true)}{field("reps", "reps", false)}</>}
            {field("distance_meters", "metres", false)}
            <TimerButton done={x.done} recorded={x.duration_seconds} running={running} t0={running ? sw!.t0 : null}
              next={isNext} pulse={isNext && cue} label={x.label} onTap={() => tap(i)} />
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {roundBlocks(log).map((b) => (
        <section key={b.round} aria-label={`Round ${b.round}`}>
          <div className="sec">
            <h2>Round {b.round}</h2>
            <span className="label sec-n">{b.items.filter(({ x }) => x.done).length} / {b.items.length}</span>
          </div>
          {b.items.map(({ x, i }) => i === openI ? open(x, i) : (
            <Folded key={i} title={x.label} done={x.done} text={x.done ? itemSummary(x) : x.target_text} onOpen={() => setPicked(i)} />
          ))}
        </section>
      ))}
      {!log.planned_session_id && (
        <>
          {!items.length && <div className="sec"><h2>Stations</h2></div>}
          <AddStation onAdd={(t) => { commit(addItem(log, t, nowIso())); setPicked(items.length); }} />
        </>
      )}

      <Sheet open={undo != null} onClose={() => setUndo(null)}>
        <b>Undo this?</b>
        <p className="mute">It goes back to ▶ and its time is cleared. What you typed stays.</p>
        <div className="row">
          <button onClick={() => setUndo(null)}>Keep</button>
          <button className="danger" onClick={() => { if (undo != null) commit(undoItem(log, undo, nowIso())); setUndo(null); }}>Undo</button>
        </div>
      </Sheet>
    </>
  );
}
