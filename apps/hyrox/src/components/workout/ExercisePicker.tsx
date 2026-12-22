// src/components/workout/ExercisePicker.tsx
// "+ Add exercise" / "⇄ Replace": search box; Done before (history, last top set), Exercises (bank: muscles ·
// equipment), and "Add “…” as custom". ADD / Enter takes the exact name (bank, alias or history) else a custom one.
import { useMemo, useState } from "react";
import { exactPick, muscleText, pickerOptions, type BankRow, type ExercisePick } from "../../lib/bank";
import { lastText } from "../../lib/history";
import type { LastIndex } from "../../lib/types";
import { Sheet2 } from "./parts";

export default function ExercisePicker({ open, title, sub, inputLabel, action, bank, last, onClose, onPick }: {
  open: boolean; title: string; sub?: string; inputLabel: string; action: string;
  bank: BankRow[]; last: LastIndex; onClose: () => void; onPick: (p: ExercisePick) => void;
}) {
  const [q, setQ] = useState("");
  const o = useMemo(() => pickerOptions(q, bank, last), [q, bank, last]);
  // the text is cleared on every way out, so a reopened sheet never shows the last search
  const close = () => { setQ(""); onClose(); };
  const pick = (p: ExercisePick) => { setQ(""); onPick(p); };
  return (
    <Sheet2 open={open} onClose={close} label={title}>
      <div className="sh-head">
        <h2 className="sh-title">{title}</h2>
        {sub && <span className="sh-sub">{sub}</span>}
      </div>
      <form className="pk-search" onSubmit={(ev) => { ev.preventDefault(); if (q.trim()) pick(exactPick(q, bank, last)); }}>
        <input className="sh-input" type="search" enterKeyHint="done" aria-label={inputLabel} autoFocus value={q} placeholder="Search or type a name"
          autoComplete="off" onChange={(ev) => setQ(ev.target.value)} />
        <button type="submit" className="btn-1" disabled={!q.trim()}>{action}</button>
      </form>
      <div className="pk-list">
        {o.best && (
          <button type="button" className="pk-row pk-best" onClick={() => pick(o.best!)}>
            <b>{o.best.title}</b>
            <span>{o.best.template_id && last[o.best.template_id] ? lastText(last[o.best.template_id])
              : (() => { const r = bank.find((x) => x.id === o.best!.template_id); return r ? [muscleText(r), r.equipment.join(", ")].filter(Boolean).join(" · ") : ""; })()}</span>
          </button>
        )}
        {o.doneBefore.length > 0 && <div className="pk-h">DONE BEFORE</div>}
        {o.doneBefore.slice(0, 30).map((d) => (
          <button key={d.template_id} type="button" className="pk-row" onClick={() => pick({ title: d.title, template_id: d.template_id })}>
            <b>{d.title}</b><span>{lastText(last[d.template_id])}</span>
          </button>
        ))}
        {o.bank.length > 0 && <div className="pk-h">EXERCISES</div>}
        {o.bank.map((r) => (
          <button key={r.id} type="button" className="pk-row" onClick={() => pick({ title: r.name, template_id: r.id })}>
            <b>{r.name}</b><span>{[muscleText(r), r.equipment.join(", ")].filter(Boolean).join(" · ")}</span>
          </button>
        ))}
        {o.custom && (
          <button type="button" className="pk-row pk-custom" onClick={() => pick({ title: o.custom!, template_id: null })}>
            <b>Add “{o.custom}” as custom</b><span>Not in the bank: saved with this name</span>
          </button>
        )}
        {!q && bank.length > 0 && <p className="mute pk-hint">Type to search {bank.length} exercises.</p>}
        {!q && bank.length === 0 && <p className="mute pk-hint">Exercise bank not loaded yet: type a name.</p>}
      </div>
      <button type="button" className="btn-2" onClick={close}>CANCEL</button>
    </Sheet2>
  );
}
