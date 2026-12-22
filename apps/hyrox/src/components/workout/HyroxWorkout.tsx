// 07 workout-hyrox: rounds are the sections. A finished round folds into one strip of station times;
// the current station is a card (KG + METRES or REPS, timer button); technique cue behind ⓘ.
import { useEffect, useState } from "react";
import { fmtS } from "../../lib/dates";
import { addItem, repeatRounds, stopItemTimer, undoItem, updateItem } from "../../lib/logs";
import type { HyroxItem, SessionLog } from "../../lib/types";
import { currentItem, inRound, itemPlanTarget, itemSummary, nextAfterItem, prevRoundTime, roundStats, shortStation, stationUnit } from "../../lib/workout";
import { useTimers } from "../../state/Timers";
import { NumInput } from "../ui";
import { AddForm, CoachNote, ConfirmSheet, SectionHead, TimerButton, type TimerState } from "./parts";

const nowIso = () => new Date().toISOString();
const STATIONS = ["Run", "SkiErg", "Sled push", "Sled pull", "Burpee broad jumps", "Rowing", "Farmers carry", "Sandbag lunges", "Wall balls"];
const itemKey = (id: string, i: number) => `h:${id}:${i}`;

function StationCard({ log, i, isCurrent, commit, onUndo, planning }: {
  log: SessionLog; i: number; isCurrent: boolean; commit: (l: SessionLog) => void; onUndo: () => void; planning: boolean;
}) {
  const { sw, startSw, stopSw, startRest } = useTimers();
  const items = log.payload.items!;
  const x = items[i];
  const key = itemKey(log.id, i);
  const running = sw?.key === key;
  const prev = prevRoundTime(items, i);
  const st: TimerState = running ? "running" : x.done ? "done" : isCurrent ? "ready" : "idle";
  const look = planning ? "" : running || (isCurrent && !x.done) ? "cur" : x.done ? "done" : "";
  const run = x.segment_type === "run";
  const second = stationUnit(x, !log.planned_session_id);
  const cols = run ? 1 : 2;
  const tap = () => {
    if (running) {
      const r = stopItemTimer(log, i, stopSw(), nowIso());
      commit(r.log);
      startRest(r.rest, nextAfterItem(r.log, i));
    } else if (x.done) onUndo();
    else startSw(key);
  };
  const target = [x.target_text, x.rest_seconds ? `rest ${fmtS(x.rest_seconds)} after` : ""].filter(Boolean).join(" · ");
  return (
    <div className="ex-card">
      <CoachNote note={x.notes}>
        <h3 className="ex-name">{x.label}</h3>
        {target && <span className="ex-target">{target}</span>}
        {prev && <span className="ex-last">Round {prev.round}: {fmtS(prev.seconds)}</span>}
      </CoachNote>
      <div className="sgrid hgrid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))${planning ? "" : " 104px"}` }}>
        {!run && <span className="h">KG</span>}
        <span className="h">{second === "distance" ? "METRES" : "REPS"}</span>
        {!planning && <span className="h">TIME</span>}
        {!run && (
          <NumInput label={`${x.label} kg`} className={`sin ${look}`} value={x.weight_kg} placeholder={x.ph.weight_kg}
            onCommit={(v) => commit(updateItem(log, i, { weight_kg: v }, nowIso()))} />
        )}
        {second === "distance" ? (
          <NumInput label={`${x.label} metres`} className={`sin ${look}`} decimal={false} value={x.distance_meters}
            placeholder={x.ph.distance_meters} onCommit={(v) => commit(updateItem(log, i, { distance_meters: v }, nowIso()))} />
        ) : (
          <NumInput label={`${x.label} reps`} className={`sin ${look}`} decimal={false} value={x.reps} placeholder={x.ph.reps}
            onCommit={(v) => commit(updateItem(log, i, { reps: v }, nowIso()))} />
        )}
        {!planning && <TimerButton state={st} seconds={x.duration_seconds} label={x.label} big onTap={tap} />}
      </div>
    </div>
  );
}

/** Warm-up / cool-down item (design 07): name + cue, one timer button; no KG / REPS fields. */
function PrepCard({ log, i, isCurrent, commit, onUndo }: {
  log: SessionLog; i: number; isCurrent: boolean; commit: (l: SessionLog) => void; onUndo: () => void;
}) {
  const { sw, startSw, stopSw } = useTimers();
  const x = log.payload.items![i];
  const key = itemKey(log.id, i);
  const running = sw?.key === key;
  const st: TimerState = running ? "running" : x.done ? "done" : isCurrent ? "ready" : "idle";
  const tap = () => {
    if (running) commit(stopItemTimer(log, i, stopSw(), nowIso()).log);
    else if (x.done) onUndo();
    else startSw(key);
  };
  return (
    <div className="ex-card">
      <CoachNote note={x.notes}>
        <h3 className="ex-name">{x.label}</h3>
        {x.target_text && <span className="ex-target">{x.target_text}</span>}
      </CoachNote>
      <div className="sgrid hgrid" style={{ gridTemplateColumns: "minmax(0, 1fr) 104px" }}>
        <span className="h" />
        <span className="h">TIME</span>
        <span />
        <TimerButton state={st} seconds={x.duration_seconds} label={x.label} big onTap={tap} />
      </div>
    </div>
  );
}

function Row({ x, onOpen, planning }: { x: HyroxItem; onOpen: () => void; planning?: boolean }) {
  const target = planning ? itemPlanTarget(x) : x.target_text;
  // Planning: later rounds are copies of round 1, shown, not edited (a change to round 1 is copied again).
  if (planning && x.round > 1 && !x.section)
    return (
      <div className="wrow next copy">
        <span className="nm">{x.label}</span><span className="meta">{target || "as round 1"}</span>
      </div>
    );
  if (x.done)
    return (
      <button className="wrow done" onClick={onOpen}>
        <span><span className="nm">{x.label}</span> · {itemSummary(x)}</span>
        <span className="tm">{x.duration_seconds ? fmtS(x.duration_seconds) : "—"}</span>
      </button>
    );
  return (
    <button className="wrow next" onClick={onOpen}>
      <span className="nm">{x.label}</span><span className="meta">{target}</span>
    </button>
  );
}

export default function HyroxWorkout({ log, commit, planning = false }: {
  log: SessionLog; commit: (l: SessionLog) => void;
  /** Planned ahead: kg / metres / reps typed are targets; round 1's stations repeat for the rounds chosen. */
  planning?: boolean;
}) {
  const items = log.payload.items ?? [];
  const cur = currentItem(log);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [cur, items.length]);
  const open = picked ?? cur;
  const [undo, setUndo] = useState<number | null>(null);
  const rounds = [...new Set(items.filter(inRound).map((x) => x.round))].sort((a, b) => a - b);
  const nRounds = Math.max(1, ...rounds);
  const prep = (section: "warmup" | "cooldown", title: string) => {
    const idx = items.map((x, i) => ({ x, i })).filter(({ x }) => x.section === section);
    if (!idx.length) return null;
    const done = idx.every(({ x }) => x.done);
    return (
      <section className="sec" aria-label={title}>
        <SectionHead title={title} done={done && !planning} count={planning ? undefined : `${idx.filter(({ x }) => x.done).length} / ${idx.length}`} />
        {idx.map(({ x, i }) => i === open
          ? (planning ? <Row key={i} x={x} onOpen={() => setPicked(i)} />
            : <PrepCard key={i} log={log} i={i} isCurrent={i === cur} commit={commit} onUndo={() => setUndo(i)} />)
          : <Row key={i} x={x} onOpen={() => setPicked(i)} />)}
      </section>
    );
  };

  return (
    <>
      {prep("warmup", "Warm-up")}
      {rounds.map((r) => {
        const idx = items.map((x, i) => ({ x, i })).filter(({ x }) => inRound(x) && x.round === r);
        const s = roundStats(items, r);
        const folded = s.done === s.total && s.total > 0 && !idx.some(({ i }) => i === open);
        return (
          <section className="sec" key={r} aria-label={`Round ${r}`}>
            <SectionHead title={`Round ${r}`} done={folded} lg
              count={planning ? undefined : `${s.done} / ${s.total}${s.done === s.total && s.total ? ` · ${fmtS(s.seconds)}` : ""}`} />
            {folded ? (
              <button className="strip" style={{ gridTemplateColumns: `repeat(${Math.min(4, idx.length)}, minmax(0, 1fr))` }}
                aria-label={`Round ${r}, done in ${fmtS(s.seconds)}. Show it`} onClick={() => setPicked(idx[0].i)}>
                {idx.map(({ x, i }) => (
                  <span key={i}><span className="k">{shortStation(x)}</span><span className="v">{x.duration_seconds ? fmtS(x.duration_seconds) : "—"}</span></span>
                ))}
              </button>
            ) : idx.map(({ x, i }) => i === open && !(planning && x.round > 1)
              ? <StationCard key={i} log={log} i={i} isCurrent={i === cur} commit={commit} onUndo={() => setUndo(i)} planning={planning} />
              : <Row key={i} x={x} planning={planning} onOpen={() => setPicked(i)} />)}
          </section>
        );
      })}
      {prep("cooldown", "Cool-down")}
      {!log.planned_session_id && (
        <section className="sec" aria-label="Add a station">
          {planning && (
            <label className="rounds-in">
              <span>ROUNDS</span>
              <NumInput label="Rounds" className="sin" decimal={false} value={nRounds}
                onCommit={(v) => { if (v != null && v >= 1) commit(repeatRounds(log, v, nowIso())); }} />
              <span className="mute">Round 1's stations, repeated</span>
            </label>
          )}
          <datalist id="stations">{STATIONS.map((t) => <option key={t} value={t} />)}</datalist>
          <AddForm text={planning ? "+ Add station to round 1" : "+ Add station"} label="Station name" list="stations"
            onAdd={(t) => {
              const added = addItem(log, t, nowIso());
              commit(planning && nRounds > 1 ? repeatRounds(added, nRounds, nowIso()) : added);
            }} />
        </section>
      )}
      <ConfirmSheet open={undo != null} title="Undo this?" sub="It goes back to ▶ and its time is cleared. What you typed stays."
        no="KEEP" yes="UNDO" onNo={() => setUndo(null)}
        onYes={() => { if (undo != null) commit(undoItem(log, undo, nowIso())); setUndo(null); }} />
    </>
  );
}
