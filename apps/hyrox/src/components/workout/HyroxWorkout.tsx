// 07 workout-hyrox, in blocks (ENDUR format): each block is a section (name, round r / N, OPTIONAL with SKIP); a
// finished round folds into one strip of times; the current item is a card (KG + REPS / METRES / CAL, timer); rest
// after an item = its own, or the block's rest at the end of a round. Planning mode is the block builder.
// Own sessions (no coach plan) can add a block or an exercise live; coach sessions show their derived blocks.
import { useEffect, useState } from "react";
import type { BankRow } from "../../lib/bank";
import { addBlock, addBlockItem, blocksOf, itemUnit, restAfter, skipBlock } from "../../lib/blocks";
import { fmtS } from "../../lib/dates";
import { stopItemTimer, undoItem, updateItem } from "../../lib/logs";
import type { HyroxBlock, HyroxItem, LastIndex, SessionLog } from "../../lib/types";
import { currentItem, itemPlanTarget, itemSummary, nextAfterItem, prevRoundTime, shortStation } from "../../lib/workout";
import { useTimers } from "../../state/Timers";
import { NumInput } from "../ui";
import BlockEditor from "./BlockEditor";
import ExercisePicker from "./ExercisePicker";
import { CoachNote, ConfirmSheet, SectionHead, TimerButton, type TimerState } from "./parts";

const nowIso = () => new Date().toISOString();
const itemKey = (id: string, i: number) => `h:${id}:${i}`;
const newId = () => `b_${crypto.randomUUID().slice(0, 8)}`;
const NO_LOAD = new Set(["skierg", "rowing", "burpee_broad_jumps"]);

/** What the item asks for, from the plan / builder (placeholders), never from what was typed live. */
const targetOf = (x: HyroxItem): string =>
  x.unit ? itemPlanTarget({ ...x, weight_kg: null, reps: null, distance_meters: null, duration_seconds: null, calories: null }) : x.target_text;

const blockBadge = (b: HyroxBlock): string =>
  b.type === "emom" ? `EMOM · every ${fmtS(b.interval_seconds ?? 60)}` : b.type === "amrap" ? `AMRAP${b.cap_seconds ? ` · ${fmtS(b.cap_seconds)}` : ""}` : "";

function StationCard({ log, i, isCurrent, commit, onUndo }: {
  log: SessionLog; i: number; isCurrent: boolean; commit: (l: SessionLog) => void; onUndo: () => void;
}) {
  const { sw, startSw, stopSw, startRest } = useTimers();
  const x = log.payload.items![i];
  const key = itemKey(log.id, i);
  const running = sw?.key === key;
  const prev = prevRoundTime(log.payload.items!, i);
  const st: TimerState = running ? "running" : x.done ? "done" : isCurrent ? "ready" : "idle";
  const look = running || (isCurrent && !x.done) ? "cur" : x.done ? "done" : "";
  const u = itemUnit(x, !log.planned_session_id);
  // No load on a run, an erg or burpee broad jumps (unless one was planned or typed).
  const kgBox = x.segment_type !== "run" && x.segment_type !== "prep"
    && !(NO_LOAD.has(x.station ?? "") && x.ph.weight_kg == null && x.weight_kg == null);
  const second = u === "seconds" ? null : u;
  const cols = (kgBox ? 1 : 0) + (second ? 1 : 0);
  const tap = () => {
    if (running) {
      const r = stopItemTimer(log, i, stopSw(), nowIso());
      commit(r.log);
      startRest(restAfter(r.log, i), nextAfterItem(r.log, i));
    } else if (x.done) onUndo();
    else startSw(key);
  };
  const target = [targetOf(x), !x.unit && x.rest_seconds ? `rest ${fmtS(x.rest_seconds)} after` : ""].filter(Boolean).join(" · ");
  return (
    <div className="ex-card">
      <CoachNote note={x.notes}>
        <h3 className="ex-name">{x.label}</h3>
        {target && <span className="ex-target">{target}</span>}
        {prev && <span className="ex-last">Round {prev.round}: {fmtS(prev.seconds)}</span>}
      </CoachNote>
      <div className="sgrid hgrid" style={{ gridTemplateColumns: `${cols ? `repeat(${cols}, minmax(0, 1fr)) ` : "minmax(0, 1fr) "}104px` }}>
        {kgBox && <span className="h">KG</span>}
        {second && <span className="h">{second === "distance" ? "METRES" : second === "calories" ? "CAL" : "REPS"}</span>}
        {!cols && <span className="h" />}
        <span className="h">TIME</span>
        {kgBox && (
          <NumInput label={`${x.label} kg`} className={`sin ${look}`} value={x.weight_kg} placeholder={x.ph.weight_kg}
            onCommit={(v) => commit(updateItem(log, i, { weight_kg: v }, nowIso()))} />
        )}
        {second === "distance" && (
          <NumInput label={`${x.label} metres`} className={`sin ${look}`} decimal={false} value={x.distance_meters}
            placeholder={x.ph.distance_meters} onCommit={(v) => commit(updateItem(log, i, { distance_meters: v }, nowIso()))} />
        )}
        {second === "calories" && (
          <NumInput label={`${x.label} calories`} className={`sin ${look}`} decimal={false} value={x.calories ?? null}
            placeholder={x.ph.calories ?? undefined} onCommit={(v) => commit(updateItem(log, i, { calories: v }, nowIso()))} />
        )}
        {(second === "reps" || second === "max") && (
          <NumInput label={`${x.label} reps`} className={`sin ${look}`} decimal={false} value={x.reps}
            placeholder={second === "max" ? undefined : x.ph.reps} onCommit={(v) => commit(updateItem(log, i, { reps: v }, nowIso()))} />
        )}
        {!cols && <span />}
        <TimerButton state={st} seconds={x.duration_seconds} label={x.label} big onTap={tap} />
      </div>
    </div>
  );
}

/** Coach warm-up / cool-down item (design 07): name + cue, one timer button. */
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
        <span className="h" /><span className="h">TIME</span><span />
        <TimerButton state={st} seconds={x.duration_seconds} label={x.label} big onTap={tap} />
      </div>
    </div>
  );
}

function Row({ x, onOpen }: { x: HyroxItem; onOpen: () => void }) {
  if (x.done)
    return (
      <button className="wrow done" onClick={onOpen}>
        <span><span className="nm">{x.label}</span> · {x.unit ? itemPlanTarget(x) : itemSummary(x)}</span>
        <span className="tm">{x.duration_seconds ? fmtS(x.duration_seconds) : "—"}</span>
      </button>
    );
  return (
    <button className="wrow next" onClick={onOpen}>
      <span className="nm">{x.label}</span><span className="meta">{targetOf(x)}</span>
    </button>
  );
}

export default function HyroxWorkout({ log, commit, planning = false, bank = [], last = {} }: {
  log: SessionLog; commit: (l: SessionLog) => void;
  /** Planned ahead / saved session: the block builder (targets, no timers). */
  planning?: boolean;
  bank?: BankRow[]; last?: LastIndex;
}) {
  const items = log.payload.items ?? [];
  const cur = currentItem(log);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [cur, items.length]);
  const open = picked ?? cur;
  const [undo, setUndo] = useState<number | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [presets, setPresets] = useState(false);
  const own = !log.planned_session_id;
  const { sw } = useTimers();
  /** A timer is keyed by an item's index: no structural change while one runs on this session. */
  const locked = !!sw?.key.startsWith(`h:${log.id}:`);

  if (planning && own) return <BlockEditor log={log} bank={bank} last={last} commit={commit} />;

  const card = (x: HyroxItem, i: number) => (x.segment_type === "prep"
    ? <PrepCard key={i} log={log} i={i} isCurrent={i === cur} commit={commit} onUndo={() => setUndo(i)} />
    : <StationCard key={i} log={log} i={i} isCurrent={i === cur} commit={commit} onUndo={() => setUndo(i)} />);

  return (
    <>
      {blocksOf(log).map(({ block: b, items: its }) => {
        const done = its.filter(({ x }) => x.done).length;
        const rounds = [...new Set(its.map(({ x }) => x.round))].sort((a, c) => a - c);
        const badge = blockBadge(b);
        const sub = [badge, b.rounds > 1 ? `${b.rounds} rounds` : "", b.rest_seconds ? `rest ${fmtS(b.rest_seconds)} after each round` : "",
          b.optional ? "optional" : ""].filter(Boolean).join(" · ");
        return (
          <section className="sec" key={b.id} aria-label={b.name}>
            <SectionHead title={b.name} done={its.length > 0 && done === its.length} lg={b.section === "main"}
              count={its.length ? `${done} / ${its.length}` : undefined} />
            {sub && <span className="bk-sub">{sub}</span>}
            {b.optional && done < its.length && (
              <button className="quiet-link" onClick={() => commit(skipBlock(log, b.id, nowIso()))}>Skip {b.name.toLowerCase()}</button>
            )}
            {rounds.map((r) => {
              const idx = its.filter(({ x }) => x.round === r);
              const rDone = idx.every(({ x }) => x.done);
              const folded = (b.rounds > 1 || b.section === "main") && rDone && idx.length > 0 && !idx.some(({ i }) => i === open);
              const secs = idx.reduce((a, { x }) => a + (x.duration_seconds ?? 0), 0);
              return (
                <div key={r} className="bk-round">
                  {b.rounds > 1 && <span className="bk-rh">Round {r} / {b.rounds}</span>}
                  {folded ? (
                    <button className="strip" style={{ gridTemplateColumns: `repeat(${Math.min(4, idx.length)}, minmax(0, 1fr))` }}
                      aria-label={`Round ${r}, done in ${fmtS(secs)} (${b.name}). Show it`} onClick={() => setPicked(idx[0].i)}>
                      {idx.map(({ x, i }) => (
                        <span key={i}><span className="k">{shortStation(x)}</span><span className="v">{x.duration_seconds ? fmtS(x.duration_seconds) : "—"}</span></span>
                      ))}
                    </button>
                  ) : idx.map(({ x, i }) => (i === open ? card(x, i) : <Row key={i} x={x} onOpen={() => setPicked(i)} />))}
                </div>
              );
            })}
            {own && <button className="dashed" disabled={locked} onClick={() => setAdding(b.id)}>+ Add exercise</button>}
          </section>
        );
      })}
      {own && (presets ? (
        <div className="bk-presets" role="group" aria-label="Add a block">
          {([["warmup", "WARM-UP"], ["main", "MAIN"], ["cooldown", "COOL-DOWN"], ["custom", "CUSTOM"]] as const).map(([p, t]) => (
            <button key={p} className="btn-2" onClick={() => { commit(addBlock(log, p, newId(), nowIso())); setPresets(false); }}>{t}</button>
          ))}
        </div>
      ) : <button className="dashed lg" disabled={locked} onClick={() => setPresets(true)}>+ Add block</button>)}

      <ExercisePicker open={adding != null} title="Add exercise" inputLabel="Exercise name (block)" action="ADD" bank={bank} last={last}
        onClose={() => setAdding(null)} onPick={(p) => { if (adding) commit(addBlockItem(log, adding, p, nowIso(), { live: true })); setAdding(null); }} />
      <ConfirmSheet open={undo != null} title="Undo this?" sub="It goes back to ▶ and its time is cleared. What you typed stays."
        no="KEEP" yes="UNDO" onNo={() => setUndo(null)}
        onYes={() => { if (undo != null) commit(undoItem(log, undo, nowIso())); setUndo(null); }} />
    </>
  );
}
