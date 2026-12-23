// One exercise of a block in the builder (design screen 01), Hevy style: name row (hold to drag, ⋮ menu), "Rest
// between sets" when it has 2+ sets, the column titles SET | MEASURE ▾ | WEIGHT ▾ (native selects over the words),
// one row of boxes per set, + SET, the note. A reps ladder has one box "21-15-9" and its rounds under it.
import { useState, type PointerEvent as RPointerEvent } from "react";
import { AMOUNT_FIELD, itemUnit, itemUnit2, loadOf, parseAmount, updateBlockItem, weightBox, type ExerciseView } from "../../../lib/blocks";
import { addSet, parseLadder, setLadder, setSetAmount, setSetLoad } from "../../../lib/builder";
import { fmtS } from "../../../lib/dates";
import type { ItemUnit, LoadUnit, SessionLog } from "../../../lib/types";
import { Icon } from "../../Icon";
import { NumInput } from "../../ui";
import { restText } from "./Wheel";

const nowIso = () => new Date().toISOString();
const MEASURES: { v: ItemUnit; label: string }[] = [{ v: "reps", label: "REPS" }, { v: "seconds", label: "TIME" }, { v: "distance", label: "DISTANCE" }];
const LOADS: { v: LoadUnit; label: string }[] = [{ v: "kg", label: "WEIGHT KG" }, { v: "lbs", label: "WEIGHT LBS" }, { v: "none", label: "NO WEIGHT" }];
const UNIT: Record<ItemUnit, string> = { reps: "reps", seconds: "", distance: "m" };
const SPOKEN: Record<ItemUnit, string> = { reps: "reps", seconds: "time", distance: "distance" };

/** A column title you tap to choose: the word stays, the iOS picker opens over it. */
function ColTitle<T extends string>({ text, label, value, options, onChange }: {
  text: string; label: string; value: T; options: { v: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <label className="sb-col">
      <span aria-hidden="true">{text} ▾</span>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
      </select>
    </label>
  );
}

const shown = (u: ItemUnit, v: number | null | undefined) => (v == null ? "" : u === "seconds" ? fmtS(v) : String(v));

/** A typed amount: reps, m:ss (also 90, 1m30s) or metres (also 1.5km); written on blur / Enter. "abc" changes nothing. */
function AmountBox({ label, u, value, ph, onCommit }: {
  label: string; u: ItemUnit; value: number | null; ph: number | null; onCommit: (v: number | null) => void;
}) {
  const [t, setT] = useState<string | null>(null);
  const cur = shown(u, value);
  return (
    <label className="sb-box">
      <input aria-label={label} inputMode={u === "reps" ? "numeric" : u === "distance" ? "decimal" : "text"} autoComplete="off"
        placeholder={ph != null ? shown(u, ph) : "0"} value={t ?? cur}
        onFocus={() => setT(cur)} onChange={(e) => setT(e.target.value)}
        onBlur={() => {
          if (t != null && t !== cur) {
            if (!t.trim()) onCommit(null);
            else { const v = parseAmount(u, t); if (v != null) onCommit(v); }
          }
          setT(null);
        }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
      {UNIT[u] && <span className="u">{UNIT[u]}</span>}
    </label>
  );
}

function WeightBox({ label, value, unit, onCommit }: { label: string; value: number | null; unit: string; onCommit: (v: number | null) => void }) {
  return (
    <label className="sb-box">
      <NumInput label={label} value={value} placeholder={0} onCommit={onCommit} />
      <span className="u">{unit}</span>
    </label>
  );
}

/** "21-15-9": one number per round; the rounds under it follow what is typed. */
function LadderBox({ value, onCommit, onTyping }: { value: string; onCommit: (v: number[] | null) => void; onTyping: (t: string | null) => void }) {
  const [t, setT] = useState<string | null>(null);
  const type = (v: string | null) => { setT(v); onTyping(v); };
  return (
    <label className="sb-box">
      <input aria-label="Reps ladder, one number per round" inputMode="text" autoComplete="off" placeholder="21-15-9" value={t ?? value}
        onFocus={() => type(value)} onChange={(e) => type(e.target.value)}
        onBlur={() => { if (t != null && t !== value) onCommit(parseLadder(t)); type(null); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
      <span className="u">reps</span>
    </label>
  );
}

export interface ExerciseActions {
  onMenu: () => void; onRestSets: () => void; onNote: () => void; onRemoveSet: (k: number) => void;
}

export default function ExerciseSets({ log, blockId, ex, ladder, kind, commit, act, grip }: {
  log: SessionLog; blockId: string; ex: ExerciseView;
  /** This exercise's ladder values (one per round), when it is the block's ladder. */
  ladder: (number | null)[] | null;
  kind?: string | null; commit: (l: SessionLog) => void; act: ExerciseActions;
  grip: { onPointerDown: (ev: RPointerEvent) => void; onContextMenu: (ev: { preventDefault: () => void }) => void };
}) {
  const [typing, setTyping] = useState<string | null>(null);
  const x = ex.sets[0];
  const u = itemUnit(x, true);
  const f = AMOUNT_FIELD[u];
  const load = weightBox(x, kind);
  const unit = x.load_unit === "lbs" ? "lbs" : "kg";
  const second = load ? "WEIGHT" : itemUnit2(x) === "seconds" ? "TIME" : "DISTANCE";
  const loadSel: LoadUnit = load ? (x.load_unit === "lbs" ? "lbs" : "kg") : "none";
  const set = (patch: Parameters<typeof updateBlockItem>[3]) => commit(updateBlockItem(log, blockId, ex.ex_id, patch, nowIso()));
  const measure = (text: string) => (
    <ColTitle text={text} label={`What ${x.label} measures`} value={u} options={MEASURES} onChange={(v) => set({ unit: v })} />
  );
  const weight = (
    <ColTitle text={second} label={`Weight for ${x.label}`} value={loadSel} options={LOADS} onChange={(v) => set({ load_unit: v })} />
  );
  const live = <span className="sb-live">recorded live</span>;
  const steps = ladder ? (typing != null ? parseLadder(typing) ?? ladder : ladder) : [];

  return (
    <>
      <div className="sb-ex-name" {...grip}>
        <Icon name="grip" size={18} color="var(--text-4)" />
        <span className="nm">{x.label}</span>
        <button data-nodrag className="sb-more" aria-label={`More for ${x.label}`} onClick={act.onMenu}><Icon name="more" size={18} /></button>
      </div>
      {ladder ? (
        <div className="sb-ladder">
          <div className="sb-cols lad">{measure("REPS LADDER")}{weight}</div>
          <div className="sb-cols lad">
            <LadderBox value={ladder.map((v) => v ?? "").join("-").replace(/^-+$/, "")} onTyping={setTyping}
              onCommit={(v) => { if (v) commit(setLadder(log, blockId, ex.ex_id, v, nowIso())); }} />
            {load ? <WeightBox label={`${x.label} weight`} value={loadOf(x)} unit={unit}
              onCommit={(v) => commit(setSetLoad(log, blockId, ex.ex_id, 1, v, nowIso()))} /> : live}
          </div>
          <div className="sb-steps" aria-label="Reps per round">
            {steps.map((v, r) => <span key={r}>Round {r + 1} <b>{v ?? "—"}</b></span>)}
          </div>
        </div>
      ) : (
        <>
          {ex.sets.length > 1 && (
            <button className="sb-pill" onClick={act.onRestSets}>
              <Icon name="watch" size={14} />Rest between sets <b>{restText(x.rest_seconds)}</b>
            </button>
          )}
          <div className="sb-cols"><span className="sb-col">SET</span>{measure(MEASURES.find((m) => m.v === u)!.label)}{weight}</div>
          {ex.sets.map((s, k) => (
            <div className="sb-cols sb-set" key={k}>
              <button className="sb-n" aria-label={`Set ${k + 1} of ${x.label}${ex.sets.length > 1 ? ": remove" : ""}`}
                disabled={ex.sets.length < 2} onClick={() => act.onRemoveSet(k + 1)}>{k + 1}</button>
              <AmountBox label={`${x.label} set ${k + 1} ${SPOKEN[u]}`} u={u} value={s[f] ?? null} ph={s.ph[f] ?? null}
                onCommit={(v) => commit(setSetAmount(log, blockId, ex.ex_id, k + 1, v, nowIso()))} />
              {load ? <WeightBox label={`${x.label} set ${k + 1} weight`} value={loadOf(s)} unit={unit}
                onCommit={(v) => commit(setSetLoad(log, blockId, ex.ex_id, k + 1, v, nowIso()))} /> : live}
            </div>
          ))}
          <button className="sb-addset" onClick={() => commit(addSet(log, blockId, ex.ex_id, nowIso()))}>+ SET</button>
        </>
      )}
      {x.target_text && (
        <button className="sb-note" onClick={act.onNote}><Icon name="pencil" size={14} color="var(--text-3)" />{x.target_text}</button>
      )}
    </>
  );
}
