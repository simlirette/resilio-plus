import { Fragment, useState } from "react";
import { fmtS } from "../lib/dates";
import { addItem, stopItemTimer, toggleItem, updateItem } from "../lib/logs";
import type { SessionLog } from "../lib/types";
import { useTimers } from "../state/Timers";
import { NumInput, StopwatchButton } from "./ui";

const nowIso = () => new Date().toISOString();
const STATIONS = ["Run", "SkiErg", "Sled push", "Sled pull", "Burpee broad jumps", "Rowing", "Farmers carry", "Sandbag lunges", "Wall balls"];

/** Extra HYROX session (not planned): pick the stations you do. */
function AddStation({ onAdd }: { onAdd: (label: string) => void }) {
  const [name, setName] = useState("");
  return (
    <div className="card">
      <input list="stations" value={name} onChange={(e) => setName(e.target.value)} placeholder="Station (e.g. Wall balls) or Run"
        aria-label="Station name" style={{ textAlign: "left" }} />
      <datalist id="stations">{STATIONS.map((t) => <option key={t} value={t} />)}</datalist>
      <div className="row"><button disabled={!name.trim()} onClick={() => { onAdd(name); setName(""); }}>+ Add station</button></div>
    </div>
  );
}

export default function HyroxLog({ log, commit }: { log: SessionLog; commit: (l: SessionLog) => void }) {
  const { sw, startSw, stopSw, startRest } = useTimers();
  const items = log.payload.items ?? [];
  return (
    <>
      {items.map((x, i) => {
        const key = `h:${log.id}:${i}`;
        const running = sw?.key === key;
        return (
          <Fragment key={i}>
            {x.segment_index === 0 && <h2>Round {x.round}</h2>}
            <div className={`card ${x.done ? "done-row" : ""}`}>
              <div className="top">
                <h3>{x.label}</h3>
                <button className={`ck ${x.done ? "on" : ""}`} style={{ width: 48 }} aria-label={`${x.label} done`} aria-pressed={x.done}
                  onClick={() => { const r = toggleItem(log, i, nowIso()); commit(r.log); startRest(r.rest); }}>✓</button>
              </div>
              <div className="tgt">{x.target_text}{x.rest_seconds ? ` · rest ${fmtS(x.rest_seconds)}` : ""}</div>
              {x.notes && x.round === 1 && <div className="note">{x.notes}</div>}
              <div className="sets" style={{ gridTemplateColumns: "1fr 1fr 1fr 1.3fr" }}>
                <span className="h">kg</span><span className="h">Reps</span><span className="h">m</span><span className="h">Time</span>
                <NumInput label={`${x.label} kg`} value={x.weight_kg} placeholder={x.ph.weight_kg}
                  onCommit={(v) => commit(updateItem(log, i, { weight_kg: v }, nowIso()))} />
                <NumInput label={`${x.label} reps`} decimal={false} value={x.reps} placeholder={x.ph.reps}
                  onCommit={(v) => commit(updateItem(log, i, { reps: v }, nowIso()))} />
                <NumInput label={`${x.label} metres`} decimal={false} value={x.distance_meters} placeholder={x.ph.distance_meters}
                  onCommit={(v) => commit(updateItem(log, i, { distance_meters: v }, nowIso()))} />
                <StopwatchButton label={`${x.label} stopwatch`} running={running} t0={running ? sw!.t0 : null}
                  recorded={x.duration_seconds} onToggle={() => {
                    if (running) { const r = stopItemTimer(log, i, stopSw(), nowIso()); commit(r.log); startRest(r.rest); }
                    else startSw(key);
                  }} />
              </div>
            </div>
          </Fragment>
        );
      })}
      {!log.planned_session_id && <AddStation onAdd={(t) => commit(addItem(log, t, nowIso()))} />}
    </>
  );
}
