// HYROX session builder, lean (ENDUR screens): numbered block cards (name · Optional · min); one open at a time
// shows "N rounds · Rest after each round ✎" and its exercises ("Tempo Bike   90 s"). Editing happens in two small
// sheets: the block (name, rounds, rest, optional, Normal / EMOM / AMRAP) and the exercise (REPS / TIME / DISTANCE /
// MAX with its amount or one per round; next to it the weight in KG or LBS, or, without a weight, what the session
// records: the time of a set distance, the distance of a set time; note). "+ Add exercise" uses the same picker as lifting (done before, bank, custom).
import { useState } from "react";
import type { BankRow } from "../../lib/bank";
import {
  addBlock, addBlockItem, amountLine, amountsText, blockMinutes, blocksOf, hasLoad, itemUnit, itemUnit2, loadOf, MAX_BLOCK_ROUNDS, parseAmount,
  removeBlock, removeBlockItem, setAmounts, setBlockRounds, setLoad, updateBlock, updateBlockItem,
} from "../../lib/blocks";
import { fmtS, parseDuration } from "../../lib/dates";
import type { HyroxBlock, HyroxItem, LastIndex, LoadUnit, MaxOf, SessionLog } from "../../lib/types";
import { NumInput } from "../ui";
import ExercisePicker from "./ExercisePicker";
import { Sheet2 } from "./parts";

const nowIso = () => new Date().toISOString();
const newId = () => `b_${crypto.randomUUID().slice(0, 8)}`;
/** The left box's title: what is counted. MAX picks what it counts (its box is then an optional time cap). */
type Measure = "reps" | "seconds" | "distance" | `max:${MaxOf}`;
const MEASURES: { u: Measure; label: string }[] = [
  { u: "reps", label: "REPS" }, { u: "seconds", label: "TIME" }, { u: "distance", label: "DISTANCE" },
  { u: "max:reps", label: "MAX REPS" }, { u: "max:seconds", label: "MAX TIME" }, { u: "max:distance", label: "MAX DISTANCE" },
];
const LOAD_UNITS: { u: LoadUnit; label: string }[] = [{ u: "kg", label: "KG" }, { u: "lbs", label: "LBS" }];
const measureOf = (x: HyroxItem): Measure => { const u = itemUnit(x, true); return u === "max" ? `max:${x.max_of ?? "reps"}` : u; };
const PLACEHOLDER = { reps: "15 or 21,15,9", seconds: "1:30 or 1m30s", distance: "1000 m" } as const;

/** A box title you tap to choose its measure: "REPS ▾" (a native select over the label, so the ▾ sits by the word). */
function MeasureTitle<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { u: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <span className="bk-mt">
      <span aria-hidden="true">{options.find((o) => o.u === value)?.label} ▾</span>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => <option key={o.u} value={o.u}>{o.label}</option>)}
      </select>
    </span>
  );
}

/** "1:30" → 90 s; a plain number is seconds ("40" → 0:40); "" → null. */
const secs = (t: string): number | null => {
  const v = t.trim();
  if (!v) return null;
  return /^\d+$/.test(v) ? Number(v) : parseDuration(v);
};
const mmss = (s: number | null | undefined) => (s ? fmtS(s) : "");

/** A text box that commits on blur / Enter. */
function TextIn({ label, value, placeholder, onCommit }: { label: string; value: string; placeholder?: string; onCommit: (v: string) => void }) {
  const [t, setT] = useState<string | null>(null);
  return (
    <input className="bk-in" aria-label={label} placeholder={placeholder} inputMode="text" autoComplete="off" value={t ?? value}
      onFocus={() => setT(value)} onChange={(e) => setT(e.target.value)}
      onBlur={() => { if (t != null && t !== value) onCommit(t); setT(null); }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}

/** "10 rounds · No rest after each round", "3 rounds · Rest 2:00 after each round · EMOM every 1:00". */
export function blockLine(b: HyroxBlock): string {
  return [`${b.rounds} round${b.rounds === 1 ? "" : "s"}`, b.rest_seconds ? `Rest ${fmtS(b.rest_seconds)} after each round` : "No rest after each round",
    b.type === "emom" ? `EMOM every ${fmtS(b.interval_seconds ?? 60)}` : b.type === "amrap" ? `AMRAP${b.cap_seconds ? ` ${fmtS(b.cap_seconds)}` : ""}` : ""]
    .filter(Boolean).join(" · ");
}

/** Numbered block header: "3  Bike Conditioning  Optional   27 min". */
export function BlockHead({ n, b, min, open, onTap }: { n: number; b: HyroxBlock; min: number | null; open?: boolean; onTap?: () => void }) {
  const inner = (
    <>
      <span className="num">{n}</span>
      <span className="nm">{b.name}</span>
      {b.optional && <span className="opt">Optional</span>}
      {min != null && <span className="min">{min} min</span>}
    </>
  );
  return onTap
    ? <button className="bk2-head" aria-expanded={open} aria-label={`${n}. ${b.name}${b.optional ? ", optional" : ""}`} onClick={onTap}>{inner}</button>
    : <div className="bk2-head">{inner}</div>;
}

export default function BlockEditor({ log, bank, last, commit }: {
  log: SessionLog; bank: BankRow[]; last: LastIndex; commit: (l: SessionLog) => void;
}) {
  const views = blocksOf(log);
  const [openId, setOpenId] = useState<string | null>(views[0]?.block.id ?? null);
  const [adding, setAdding] = useState<string | null>(null);
  const [editBlock, setEditBlock] = useState<string | null>(null);
  const [editEx, setEditEx] = useState<{ id: string; k: number } | null>(null);
  const now = nowIso;

  const eb = views.find((v) => v.block.id === editBlock)?.block;
  const ev = editEx ? views.find((v) => v.block.id === editEx.id) : undefined;
  const ex = ev && editEx ? ev.items.filter(({ x }) => x.round === 1)[editEx.k]?.x : undefined;
  const m = ex ? measureOf(ex) : "reps";
  const loadBox = ex ? hasLoad(ex, bank.find((r) => r.id === ex.template_id)?.kind) : false;

  return (
    <>
      {views.map(({ block: b, items }, n) => {
        const round1 = items.filter(({ x }) => x.round === 1).map(({ x }) => x);
        const isOpen = openId === b.id;
        return (
          <section key={b.id} className={`bk2 ${isOpen ? "open" : ""}`} aria-label={`Block ${b.name}`}>
            <BlockHead n={n + 1} b={b} min={blockMinutes(log, b.id)} open={isOpen} onTap={() => setOpenId(isOpen ? null : b.id)} />
            {isOpen && (
              <div className="bk2-body">
                <button className="bk2-line" aria-label={`Edit block ${b.name}`} onClick={() => setEditBlock(b.id)}>
                  <span>{blockLine(b)}</span><span aria-hidden="true">✎</span>
                </button>
                {round1.map((x, k) => (
                  <button key={`${k}-${x.label}`} className="bk2-ex" aria-label={`Edit ${x.label}`} onClick={() => setEditEx({ id: b.id, k })}>
                    <span className="nm">{x.label}</span><span className="amt">{amountLine(log, b.id, k) || "Set the amount"}</span>
                  </button>
                ))}
                <button className="dashed" onClick={() => setAdding(b.id)}>+ Add exercise</button>
              </div>
            )}
          </section>
        );
      })}
      <button className="dashed lg" onClick={() => { const id = newId(); commit(addBlock(log, id, now())); setOpenId(id); setEditBlock(id); }}>+ Add block</button>

      <ExercisePicker open={adding != null} title="Add exercise" inputLabel="Exercise name (block)" action="ADD" bank={bank} last={last}
        onClose={() => setAdding(null)}
        onPick={(p) => {
          if (!adding) return;
          const k = views.find((v) => v.block.id === adding)?.items.filter(({ x }) => x.round === 1).length ?? 0;
          commit(addBlockItem(log, adding, p, now()));
          setEditEx({ id: adding, k });
          setAdding(null);
        }} />

      <Sheet2 open={!!eb} onClose={() => setEditBlock(null)} label="Edit block">
        {eb && (
          <>
            <div className="sh-head"><h2 className="sh-title">Block</h2></div>
            <TextIn label="Block name" value={eb.name} placeholder="e.g. Bike Conditioning"
              onCommit={(v) => commit(updateBlock(log, eb.id, { name: v.trim() || eb.name }, now()))} />
            <div className="bk-grid">
              <label><span>ROUNDS</span>
                <NumInput label="Rounds" className="sin" decimal={false} value={eb.rounds}
                  onCommit={(v) => { if (v != null && v >= 1) commit(setBlockRounds(log, eb.id, Math.min(v, MAX_BLOCK_ROUNDS), now())); }} /></label>
              <label><span>REST AFTER EACH ROUND</span>
                <TextIn label="Rest after each round" value={mmss(eb.rest_seconds)} placeholder="0:00"
                  onCommit={(v) => commit(updateBlock(log, eb.id, { rest_seconds: secs(v) ?? 0 }, now()))} /></label>
            </div>
            <label className="toggle"><input type="checkbox" checked={eb.optional}
              onChange={(e) => commit(updateBlock(log, eb.id, { optional: e.target.checked }, now()))} /> Optional (warm-up, cool-down)</label>
            <div className="seg bk-type" role="group" aria-label="Block type">
              {(["normal", "emom", "amrap"] as const).map((t) => (
                <button key={t} aria-pressed={eb.type === t} onClick={() => commit(updateBlock(log, eb.id, { type: t }, now()))}>{t.toUpperCase()}</button>
              ))}
            </div>
            {eb.type === "emom" && <label className="bk-row"><span>EVERY</span>
              <TextIn label="EMOM interval" value={mmss(eb.interval_seconds ?? 60)} placeholder="1:00"
                onCommit={(v) => commit(updateBlock(log, eb.id, { interval_seconds: secs(v) ?? 60 }, now()))} /></label>}
            {eb.type === "amrap" && <label className="bk-row"><span>TIME CAP</span>
              <TextIn label="AMRAP time cap" value={mmss(eb.cap_seconds)} placeholder="10:00"
                onCommit={(v) => commit(updateBlock(log, eb.id, { cap_seconds: secs(v) }, now()))} /></label>}
            <div className="sh-btns">
              <button className="btn-2" onClick={() => {
                commit(removeBlock(log, eb.id, now()));
                setOpenId(views.find((v) => v.block.id !== eb.id)?.block.id ?? null);
                setEditBlock(null);
              }}>REMOVE BLOCK</button>
              <button className="btn-1" onClick={() => setEditBlock(null)}>DONE</button>
            </div>
          </>
        )}
      </Sheet2>

      <Sheet2 open={!!ex} onClose={() => setEditEx(null)} label="Edit exercise">
        {ex && editEx && (
          <>
            <div className="sh-head"><h2 className="sh-title">{ex.label}</h2></div>
            <div className="bk-grid">
              <div className="bk-amount">
                <MeasureTitle label="Measure" value={m} options={MEASURES}
                  onChange={(v) => commit(updateBlockItem(log, editEx.id, editEx.k,
                    v.startsWith("max:") ? { unit: "max", max_of: v.slice(4) as MaxOf } : { unit: v as "reps" | "seconds" | "distance" }, now()))} />
                {m.startsWith("max:") ? (
                  <TextIn label="Time cap" placeholder="Time cap (optional)" value={mmss(ex.cap_seconds)}
                    onCommit={(v) => commit(updateBlockItem(log, editEx.id, editEx.k, { cap_seconds: parseAmount("seconds", v) }, now()))} />
                ) : (() => {
                  const u = m as keyof typeof PLACEHOLDER;
                  const text = amountsText(log, editEx.id, editEx.k);
                  return (
                    <TextIn label="Amount" placeholder={PLACEHOLDER[u]}
                      value={u === "seconds" ? text.split(",").filter(Boolean).map((t) => mmss(Number(t))).join(",") : text}
                      onCommit={(v) => {
                        const vals = v.split(",").map((t) => parseAmount(u, t)).filter((n): n is number => n != null);
                        if (vals.length || !v.trim()) commit(setAmounts(log, editEx.id, editEx.k, vals, now())); // "abc" changes nothing
                      }} />
                  );
                })()}
              </div>
              {loadBox ? (
                <div className="bk-amount">
                  <MeasureTitle label="Weight unit" value={ex.load_unit ?? "kg"} options={LOAD_UNITS}
                    onChange={(v) => commit(updateBlockItem(log, editEx.id, editEx.k, { load_unit: v }, now()))} />
                  <NumInput label="Weight" className="sin" value={loadOf(ex)}
                    onCommit={(v) => commit(setLoad(log, editEx.id, editEx.k, v, now()))} />
                </div>
              ) : (
                <div className="bk-amount" aria-label="Recorded live">
                  <span className="bk-mt bk-mt-set">{itemUnit2(ex) === "seconds" ? "TIME" : "DISTANCE"}</span>
                  <span className="bk-max">{itemUnit2(ex) === "seconds" ? "Timed live" : "Logged live"}</span>
                </div>
              )}
            </div>
            <p className="mute bk-help">{m.startsWith("max:") ? "The time cap is optional: max reps in 1:00." : "One amount for every round, or one per round: 21,15,9."}</p>
            <TextIn label="Note" value={ex.target_text} placeholder={'Note: RPE 7, @2k+10", Pro weight'}
              onCommit={(v) => commit(updateBlockItem(log, editEx.id, editEx.k, { target_text: v.trim() }, now()))} />
            <div className="sh-btns">
              <button className="btn-2" onClick={() => { commit(removeBlockItem(log, editEx.id, editEx.k, now())); setEditEx(null); }}>REMOVE</button>
              <button className="btn-1" onClick={() => setEditEx(null)}>DONE</button>
            </div>
          </>
        )}
      </Sheet2>
    </>
  );
}
