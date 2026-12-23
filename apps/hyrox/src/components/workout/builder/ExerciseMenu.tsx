// The ⋮ menu of an exercise (design screen 04): reps ladder switch, note, rest between sets, replace, remove.
// No move up / down: exercises are moved by holding and dragging.
import { Icon } from "../../Icon";
import { Sheet2 } from "../parts";
import { restText } from "./Wheel";

export default function ExerciseMenu({ open, name, sub, ladder, rest, hasNote, onLadder, onNote, onRest, onReplace, onRemove, onClose }: {
  open: boolean; name: string; sub: string;
  /** Reps exercises only: on, or blocked by another exercise's ladder. */
  ladder: { on: boolean; blocked: boolean } | null;
  /** Rest between sets (not for a ladder). */
  rest: number | null;
  hasNote: boolean;
  onLadder: (on: boolean) => void; onNote: () => void; onRest: () => void; onReplace: () => void; onRemove: () => void; onClose: () => void;
}) {
  return (
    <Sheet2 open={open} onClose={onClose} label={`${name} options`} tight>
      <div className="sh-head"><h2 className="sh-title">{name}</h2><span className="sh-sub">{sub}</span></div>
      <div className="sb-menu">
        {ladder && (
          <button role="switch" aria-checked={ladder.on} disabled={ladder.blocked && !ladder.on} className="sb-menu-row tall"
            onClick={() => onLadder(!ladder.on)}>
            <Icon name="ladder" color="var(--text-2)" />
            <span className="t"><span>Reps ladder</span>
              <span className="s">{ladder.blocked && !ladder.on ? "This block already has a ladder" : "Type 21-15-9: one number per round"}</span></span>
            <span className="sb-switch" aria-hidden="true"><span /></span>
          </button>
        )}
        <button className="sb-menu-row" onClick={onNote}><Icon name="pencil" color="var(--text-2)" /><span className="t">{hasNote ? "Edit the note" : "Add a note"}</span></button>
        {rest != null && (
          <button className="sb-menu-row" onClick={onRest}>
            <Icon name="watch" color="var(--text-2)" /><span className="t">Rest between sets</span><b className="v">{restText(rest)}</b>
          </button>
        )}
        <button className="sb-menu-row" onClick={onReplace}><Icon name="swap" color="var(--text-2)" /><span className="t">Replace exercise</span></button>
        <button className="sb-menu-row" onClick={onRemove}><Icon name="trash" color="var(--text-2)" /><span className="t">Remove from block</span></button>
      </div>
      <button className="btn-2 sb-close" onClick={onClose}>CLOSE</button>
    </Sheet2>
  );
}
