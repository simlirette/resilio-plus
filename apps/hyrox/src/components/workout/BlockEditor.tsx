// Builder of a HYROX session in blocks (ENDUR format): planning mode, saved sessions. Blocks fold to one line; the
// open one shows its settings (name, rounds, rest, optional, Normal / EMOM / AMRAP) and its exercises (unit, amount or
// one amount per round, kg, each side, note, own rest). "+ Add exercise" uses the same picker as lifting.
import { useState } from "react";
import type { BankRow } from "../../lib/bank";
import {
  addBlock, addBlockItem, amountsText, blocksOf, itemUnit, MAX_BLOCK_ROUNDS, removeBlock, removeBlockItem, setAmounts,
  setBlockRounds, setItemKg, updateBlock, updateBlockItem,
} from "../../lib/blocks";
import { fmtS, parseDuration } from "../../lib/dates";
import type { HyroxBlock, ItemUnit, LastIndex, SessionLog } from "../../lib/types";
import { NumInput } from "../ui";
import ExercisePicker from "./ExercisePicker";
import { ConfirmSheet } from "./parts";

const nowIso = () => new Date().toISOString();
const newId = () => `b_${crypto.randomUUID().slice(0, 8)}`;
const UNITS: { u: ItemUnit; label: string }[] = [
  { u: "reps", label: "REPS" }, { u: "seconds", label: "TIME" }, { u: "distance", label: "METRES" }, { u: "calories", label: "CAL" }, { u: "max", label: "MAX" },
];

/** "1:30" → 90 s; a plain number is seconds ("40" → 0:40); "" → null. */
const secs = (t: string): number | null => {
  const v = t.trim();
  if (!v) return null;
  return /^\d+$/.test(v) ? Number(v) : parseDuration(v);
};
const mmss = (s: number | null | undefined) => (s ? fmtS(s) : "");

/** A text box that commits on blur / Enter (names, notes, "21,15,9", "1:30"). */
function TextIn({ label, value, placeholder, onCommit, mode = "text" }: {
  label: string; value: string; placeholder?: string; onCommit: (v: string) => void; mode?: "text" | "decimal";
}) {
  const [t, setT] = useState<string | null>(null);
  return (
    <input className="bk-in" aria-label={label} placeholder={placeholder} inputMode={mode} autoComplete="off" value={t ?? value}
      onFocus={() => setT(value)} onChange={(e) => setT(e.target.value)}
      onBlur={() => { if (t != null && t !== value) onCommit(t); setT(null); }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}

function blockTags(b: HyroxBlock): string {
  const t = [b.rounds > 1 ? `${b.rounds} rounds` : "1 round", b.rest_seconds ? `rest ${fmtS(b.rest_seconds)}` : "",
    b.type === "emom" ? `EMOM ${mmss(b.interval_seconds) || ""}` : b.type === "amrap" ? `AMRAP ${mmss(b.cap_seconds) || ""}` : "",
    b.optional ? "optional" : ""];
  return t.filter(Boolean).join(" · ");
}

export default function BlockEditor({ log, bank, last, commit }: {
  log: SessionLog; bank: BankRow[]; last: LastIndex; commit: (l: SessionLog) => void;
}) {
  const views = blocksOf(log);
  const [openId, setOpenId] = useState<string | null>(views[0]?.block.id ?? null);
  const [adding, setAdding] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; k?: number } | null>(null);
  const [presets, setPresets] = useState(false);
  const now = nowIso;
  const add = (p: "warmup" | "main" | "cooldown" | "custom") => {
    const id = newId();
    commit(addBlock(log, p, id, now()));
    setOpenId(id);
    setPresets(false);
  };

  return (
    <>
      {views.map(({ block: b, items }) => {
        const round1 = items.filter(({ x }) => x.round === 1).map(({ x }) => x);
        if (openId !== b.id)
          return (
            <button key={b.id} className="bk-fold" onClick={() => setOpenId(b.id)} aria-label={`${b.name}: ${blockTags(b)}. Open`}>
              <span className="nm">{b.name}</span>
              <span className="meta">{round1.length} exercise{round1.length === 1 ? "" : "s"} · {blockTags(b)}</span>
            </button>
          );
        return (
          <section key={b.id} className="bk-card" aria-label={`Block ${b.name}`}>
            <TextIn label="Block name" value={b.name} onCommit={(v) => commit(updateBlock(log, b.id, { name: v.trim() || b.name }, now()))} />
            <div className="bk-grid">
              <label><span>ROUNDS</span>
                <NumInput label="Rounds" className="sin" decimal={false} value={b.rounds}
                  onCommit={(v) => { if (v != null && v >= 1) commit(setBlockRounds(log, b.id, Math.min(v, MAX_BLOCK_ROUNDS), now())); }} /></label>
              <label><span>REST AFTER ROUND</span>
                <TextIn label="Rest after each round" value={mmss(b.rest_seconds)} placeholder="0:00"
                  onCommit={(v) => commit(updateBlock(log, b.id, { rest_seconds: secs(v) ?? 0 }, now()))} /></label>
            </div>
            <div className="seg bk-type" role="group" aria-label="Block type">
              {(["normal", "emom", "amrap"] as const).map((t) => (
                <button key={t} aria-pressed={b.type === t} onClick={() => commit(updateBlock(log, b.id, { type: t }, now()))}>{t.toUpperCase()}</button>
              ))}
            </div>
            {b.type === "emom" && <label className="bk-row"><span>EVERY</span>
              <TextIn label="EMOM interval" value={mmss(b.interval_seconds ?? 60)} placeholder="1:00"
                onCommit={(v) => commit(updateBlock(log, b.id, { interval_seconds: secs(v) ?? 60 }, now()))} /></label>}
            {b.type === "amrap" && <label className="bk-row"><span>TIME CAP</span>
              <TextIn label="AMRAP time cap" value={mmss(b.cap_seconds)} placeholder="10:00"
                onCommit={(v) => commit(updateBlock(log, b.id, { cap_seconds: secs(v) }, now()))} /></label>}
            <label className="toggle"><input type="checkbox" checked={b.optional}
              onChange={(e) => commit(updateBlock(log, b.id, { optional: e.target.checked }, now()))} /> Optional (can be skipped)</label>

            {round1.map((x, k) => {
              const u = itemUnit(x, true);
              return (
                <div key={`${k}-${x.label}`} className="bk-ex" role="group" aria-label={`Exercise ${x.label}`}>
                  <div className="bk-ex-head"><b>{x.label}</b>
                    <button className="dashed" aria-label={`Remove ${x.label}`} onClick={() => setDrop({ id: b.id, k })}>✕</button></div>
                  <div className="seg bk-unit" role="group" aria-label={`${x.label} unit`}>
                    {UNITS.map(({ u: v, label }) => (
                      <button key={v} aria-pressed={u === v} onClick={() => commit(updateBlockItem(log, b.id, k, { unit: v }, now()))}>{label}</button>
                    ))}
                  </div>
                  <div className="bk-grid">
                    {u !== "max" && <label><span>{u === "seconds" ? "TIME" : u === "distance" ? "METRES" : u === "calories" ? "CAL" : "REPS"}</span>
                      <TextIn label={`${x.label} amount`} placeholder={u === "seconds" ? "0:40 or 40,30,20" : "20 or 21,15,9"}
                        value={u === "seconds" ? amountsText(log, b.id, k).split(",").filter(Boolean).map((s) => mmss(Number(s))).join(",") : amountsText(log, b.id, k)}
                        onCommit={(v) => {
                          const vals = v.split(",").map((s) => (u === "seconds" ? secs(s) : Number(s.trim())))
                            .filter((n): n is number => n != null && Number.isFinite(n) && n > 0);
                          if (vals.length || !v.trim()) commit(setAmounts(log, b.id, k, vals, now())); // "abc" changes nothing
                        }} /></label>}
                    {x.segment_type !== "run" && <label><span>KG</span>
                      <NumInput label={`${x.label} kg`} className="sin" value={x.weight_kg} onCommit={(v) => commit(setItemKg(log, b.id, k, v, now()))} /></label>}
                  </div>
                  <TextIn label={`${x.label} note`} value={x.target_text} placeholder={'Note, e.g. RPE 7, @2k+10", Pro weight'}
                    onCommit={(v) => commit(updateBlockItem(log, b.id, k, { target_text: v.trim() }, now()))} />
                  <div className="bk-grid">
                    <label className="toggle"><input type="checkbox" checked={!!x.each_side}
                      onChange={(e) => commit(updateBlockItem(log, b.id, k, { each_side: e.target.checked }, now()))} /> Each side</label>
                    <label><span>OWN REST</span>
                      <TextIn label={`${x.label} rest`} value={mmss(x.rest_seconds)} placeholder="0:00"
                        onCommit={(v) => commit(updateBlockItem(log, b.id, k, { rest_seconds: secs(v) ?? 0 }, now()))} /></label>
                  </div>
                </div>
              );
            })}
            <button className="dashed lg" onClick={() => setAdding(b.id)}>+ Add exercise</button>
            <button className="quiet" onClick={() => setDrop({ id: b.id })}>Remove this block</button>
          </section>
        );
      })}

      {presets ? (
        <div className="bk-presets" role="group" aria-label="Add a block">
          {([["warmup", "WARM-UP"], ["main", "MAIN"], ["cooldown", "COOL-DOWN"], ["custom", "CUSTOM"]] as const).map(([p, t]) => (
            <button key={p} className="btn-2" onClick={() => add(p)}>{t}</button>
          ))}
        </div>
      ) : <button className="dashed lg" onClick={() => setPresets(true)}>+ Add block</button>}

      <ExercisePicker open={adding != null} title="Add exercise" inputLabel="Exercise name (block)" action="ADD" bank={bank} last={last}
        onClose={() => setAdding(null)} onPick={(p) => { if (adding) commit(addBlockItem(log, adding, p, now())); setAdding(null); }} />
      <ConfirmSheet open={!!drop} title={drop?.k != null ? "Remove this exercise?" : "Remove this block?"}
        sub={drop?.k != null ? "It is taken out of every round." : "The block and its exercises are taken out."}
        no="KEEP" yes="REMOVE" onNo={() => setDrop(null)}
        onYes={() => {
          if (drop) commit(drop.k != null ? removeBlockItem(log, drop.id, drop.k, now()) : removeBlock(log, drop.id, now()));
          if (drop && drop.k == null) setOpenId(views.find((v) => v.block.id !== drop.id)?.block.id ?? null);
          setDrop(null);
        }} />
    </>
  );
}
