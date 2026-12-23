// A block of the builder (design screen 01): header (hold to drag; tap opens / closes), the chips ROUNDS ▾ and
// NORMAL ▾, the REST line (between exercises, between rounds), its exercises (hold the name to drag inside the
// block) and + EXERCISE. While a block is dragged every block shows its header only.
// The header's toggle button lies under the whole row; the name, the pencil and the rename box are its siblings on
// top of it (the row's text lets taps through), so renaming can neither toggle the block nor start a drag.
import { useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { updateBlock, type BlockView, type ExerciseView } from "../../../lib/blocks";
import type { SessionLog } from "../../../lib/types";
import { Icon } from "../../Icon";
import ExerciseSets, { type ExerciseActions } from "./ExerciseSets";
import type { HoldDrag } from "./useHoldDrag";
import { restText } from "./Wheel";

const nowIso = () => new Date().toISOString();

type Grip = (group: string, from: number) => { onPointerDown: (ev: RPointerEvent) => void; onContextMenu: (ev: { preventDefault: () => void }) => void };

export interface Rename { editing: boolean; onStart: () => void; onDone: (text: string) => void; onCancel: () => void }

/** The block name as a text box: focused with its text selected; Enter or leaving it keeps the text, Escape drops it. */
function RenameBox({ name, onDone, onCancel }: { name: string; onDone: (text: string) => void; onCancel: () => void }) {
  const [t, setT] = useState(name);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useLayoutEffect(() => { ref.current?.focus(); ref.current?.select(); }, []); // in the tap, so iOS opens the keyboard
  const end = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    if (keep) onDone(t); else onCancel();
  };
  return (
    <input ref={ref} className="sb-rename" aria-label="Block name" autoComplete="off" enterKeyHint="done" value={t}
      onChange={(e) => setT(e.target.value)} onBlur={() => end(true)}
      onKeyDown={(e) => { if (e.key === "Enter") end(true); else if (e.key === "Escape") end(false); }} />
  );
}

export function BlockHeader({ n, name, optional, summary, min, open, rename }: {
  n: number; name: string; optional: boolean; summary: string; min: number | null; open?: boolean;
  /** Open block of the builder: a pencil after the name turns it into a text box. */
  rename?: Rename;
}) {
  return (
    <>
      <Icon name="grip" size={18} color="var(--text-4)" />
      <span className={`sb-num ${optional ? "opt" : ""}`}>{n}</span>
      <span className="sb-head-t">
        {open && rename?.editing ? (
          <RenameBox name={name} onDone={rename.onDone} onCancel={rename.onCancel} />
        ) : (
          <span className="nm-row">
            <span className="nm">{name}</span>
            {open && rename && (
              <button className="sb-pen" aria-label={`Rename ${name}`} onClick={rename.onStart}>
                <Icon name="pencil" size={16} color="var(--text-3)" />
              </button>
            )}
          </span>
        )}
        {(optional || summary) && <span className="sum">{optional && <span className="sb-opt">OPTIONAL</span>}{summary}</span>}
      </span>
      {min != null && <span className="min">{min} min</span>}
      {open !== undefined && <Icon name={open ? "chevron-up" : "chevron-down"} size={18} color="var(--text-3)" />}
    </>
  );
}

export default function BlockCard({ log, view, n, open, folded, summary, min, ladder, exercises, kindOf, commit, drag, grip, tapped,
  onToggle, onRounds, onType, onRest, exAct, onAdd }: {
  log: SessionLog; view: BlockView; n: number; open: boolean; folded: boolean; summary: string; min: number | null;
  ladder: { ex_id: string; values: (number | null)[] } | null;
  exercises: ExerciseView[]; kindOf: (templateId: string | null | undefined) => string | null;
  commit: (l: SessionLog) => void; drag: HoldDrag | null; grip: Grip; tapped: () => boolean;
  onToggle: () => void; onRounds: () => void; onType: () => void; onRest: (kind: "exercises" | "rounds") => void;
  exAct: (ex: ExerciseView) => ExerciseActions; onAdd: () => void;
}) {
  const b = view.block;
  const group = `ex:${b.id}`;
  const exDrag = drag?.group === group ? drag : null;
  const shown = open && !folded;
  const rows = exercises.map((ex, k) => ({ ex, k })).filter(({ k }) => k !== exDrag?.from);
  const lifted = exDrag ? exercises[exDrag.from] : null;
  const [renaming, setRenaming] = useState(false);
  const editing = renaming && shown;
  const hold = grip("blocks", n - 1);
  // A tap on the header while renaming only ends the rename (the box's blur): no drag, no open / close.
  const skipTap = useRef(false);
  const rename: Rename = {
    editing,
    onStart: () => setRenaming(true),
    onCancel: () => setRenaming(false),
    onDone: (text) => {
      const name = text.trim() || b.name;
      if (name !== b.name) commit(updateBlock(log, b.id, { name }, nowIso()));
      setRenaming(false);
    },
  };

  return (
    <section className="sb-card" aria-label={`Block ${n}, ${b.name}`}>
      <div className="sb-head">
        <button className="sb-hit" aria-label={`Block ${n}, ${b.name}`} aria-expanded={shown} onContextMenu={hold.onContextMenu}
          onPointerDown={(ev) => { skipTap.current = editing; if (!editing) hold.onPointerDown(ev); }}
          onClick={() => { if (skipTap.current) skipTap.current = false; else if (tapped()) onToggle(); }} />
        <BlockHeader n={n} name={b.name} optional={b.optional} summary={summary} min={min} open={shown} rename={rename} />
      </div>
      {shown && (
        <div className="sb-body">
          <div className="sb-chips">
            {ladder ? (
              <span className="sb-chip sb-chip-lad">{b.rounds} {b.rounds === 1 ? "ROUND" : "ROUNDS"}<span className="by">set by the ladder</span></span>
            ) : (
              <button className="sb-chip" aria-label={`Rounds: ${b.rounds}`} onClick={onRounds}>
                <Icon name="repeat" size={15} color="var(--text-2)" />{b.rounds} {b.rounds === 1 ? "ROUND" : "ROUNDS"} ▾
              </button>
            )}
            <button className="sb-chip" aria-label={`Block type: ${b.type}`} onClick={onType}>{b.type.toUpperCase()} ▾</button>
          </div>
          <div className="sb-rest">
            <span className="k">REST</span>
            <button className="sb-rp" aria-label={`Rest between exercises: ${restText(b.rest_between_exercises_seconds)}`} onClick={() => onRest("exercises")}>
              Exercises <b>{restText(b.rest_between_exercises_seconds)}</b>
            </button>
            {b.rounds > 1 && (
              <button className="sb-rp" aria-label={`Rest between rounds: ${restText(b.rest_seconds)}`} onClick={() => onRest("rounds")}>
                Rounds <b>{restText(b.rest_seconds)}</b>
              </button>
            )}
          </div>
          {rows.map(({ ex, k }, j) => (
            <div key={ex.ex_id}>
              {exDrag && exDrag.to === j && <div className="sb-gap ex" aria-hidden="true" />}
              <div className="sb-ex" data-drag={group} data-di={k}>
                <ExerciseSets log={log} blockId={b.id} ex={ex} kind={kindOf(ex.sets[0].template_id)} commit={commit} act={exAct(ex)}
                  ladder={ladder?.ex_id === ex.ex_id ? ladder.values : null} grip={grip(group, k)} />
              </div>
            </div>
          ))}
          {exDrag && exDrag.to >= rows.length && <div className="sb-gap ex" aria-hidden="true" />}
          {lifted && (
            <div className="sb-ghost ex" style={{ top: exDrag!.y - 24 }} role="status" aria-label={`Moving ${lifted.sets[0].label}`}>
              <Icon name="grip" size={18} color="var(--text-2)" /><span className="nm">{lifted.sets[0].label}</span>
            </div>
          )}
          <button className="sb-addex" onClick={onAdd}>+ EXERCISE</button>
        </div>
      )}
    </section>
  );
}
