// Pieces shared by the lifting (01) and HYROX (07) workout screens and their sheets (06, 13).
import { useState, type ReactNode } from "react";
import { fmtS } from "../../lib/dates";
import { splitTitle } from "../../lib/workout";
import { useNow } from "../../lib/timers";
import { useTimers } from "../../state/Timers";
import { Icon } from "../Icon";

/** Bottom sheet: scrim over the dimmed screen, handle, 22 px top corners. */
export function Sheet2({ open, onClose, label, tight, children }: {
  open: boolean; onClose: () => void; label: string; tight?: boolean; children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div className={`sheet2 ${tight ? "tight" : ""}`} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={label}>
        <div className="handle" />
        {children}
      </div>
    </div>
  );
}

/** Yes / no sheet (undo a set, discard a session). */
export function ConfirmSheet({ open, title, sub, no, yes, onNo, onYes }: {
  open: boolean; title: string; sub: string; no: string; yes: string; onNo: () => void; onYes: () => void;
}) {
  return (
    <Sheet2 open={open} onClose={onNo} label={title}>
      <div className="sh-head"><h2 className="sh-title">{title}</h2><span className="sh-sub">{sub}</span></div>
      <div className="sh-btns">
        <button className="btn-2" onClick={onNo}>{no}</button>
        <button className="btn-1" onClick={onYes}>{yes}</button>
      </div>
    </Sheet2>
  );
}

/** Exercise name with the equipment as a smaller grey suffix. Reads as the full title. */
export function Title({ title }: { title: string }) {
  const { name, equip } = splitTitle(title);
  return <>{name}{equip && <> <span className="equip">{equip}</span></>}</>;
}

/** The session's coach note, collapsed into one row above the first section. */
export function SessionNote({ note }: { note: string | null | undefined }) {
  const [open, setOpen] = useState(false);
  if (!note) return null;
  return (
    <div className="sec">
      <button className="wrow next note-row" aria-label="Session coach note" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="nm"><span className="ic"><Icon name="info" size={20} color="var(--text-2)" /><span className="dot7" /></span>Coach note</span>
        <Icon name={open ? "chevron-up" : "chevron-down"} size={18} color="var(--text-3)" strokeWidth={2} />
      </button>
      {open && <div className="coach-note">{note}</div>}
    </div>
  );
}

export function SectionHead({ title, count, done, lg }: { title: string; count?: string; done?: boolean; lg?: boolean }) {
  return (
    <div className="sec-head">
      <h2 className={`sec-title ${done ? "done" : ""}`}>{title.toUpperCase()}</h2>
      {count && <span className={`sec-count ${lg ? "lg" : ""}`}>{count}</span>}
    </div>
  );
}

export type TimerState = "idle" | "ready" | "running" | "done";

/** One control per set / station: ▶ before, ■ while running (no time shown), the final time when done. */
export function TimerButton({ state, seconds, label, big, onTap }: {
  state: TimerState; seconds: number | null; label: string; big?: boolean; onTap: () => void;
}) {
  const name = state === "running" ? `Stop ${label}`
    : state === "done" ? `${label} done${seconds ? ` in ${fmtS(seconds)}` : ""}, tap to undo`
    : `Start ${label}`;
  return (
    <button className={`tb ${state}`} aria-label={name} onClick={onTap}>
      {state === "running" ? <Icon name="stop" size={big ? 22 : 20} color="var(--on-accent)" />
        : state === "done" ? (seconds ? fmtS(seconds) : "—")
        : <Icon name="play" size={big ? 24 : 22} color={state === "ready" ? "var(--accent)" : "var(--text-3)"} />}
    </button>
  );
}

/** Lifting set ✓ (same size as the timer button): dark with a grey ✓, yellow outline on the current set,
 *  yellow ✓ once done. A done ✓ asks to undo. */
export function CompleteButton({ done, current, label, onTap }: { done: boolean; current: boolean; label: string; onTap: () => void }) {
  return (
    <button className={`tb tick ${done ? "is-done" : current ? "cur" : ""}`} aria-label={done ? `${label} done, tap to undo` : `Complete ${label}`}
      aria-pressed={done} onClick={onTap}>
      <Icon name="check" size={24} color={done ? "var(--accent)" : "var(--text-3)"} />
    </button>
  );
}

/** ⓘ: the coach note stays hidden until tapped; the yellow dot says a note exists. `actions` sit before it
 *  in the card's right corner (the lifting swap button). */
export function CoachNote({ note, actions, children }: { note: string | null | undefined; actions?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="ex-head">
        <div>{children}</div>
        {(actions || note) && (
          <span className="ex-acts">
            {actions}
            {note && (
              <button className="info-btn" aria-label="Coach note" aria-expanded={open} onClick={() => setOpen(!open)}>
                <Icon name="info" size={20} color="var(--text-2)" />
                <span className="dot7" />
              </button>
            )}
          </span>
        )}
      </div>
      {note && open && <div className="coach-note">{note}</div>}
    </>
  );
}

/** Dashed "+ Add …" that opens a name field (with suggestions) and an ADD button. */
export function AddForm({ text, label, list, onAdd }: { text: string; label: string; list: string; onAdd: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  if (!open) return <button className="dashed lg" onClick={() => setOpen(true)}>{text}</button>;
  const add = () => { if (name.trim()) { onAdd(name); setName(""); setOpen(false); } };
  return (
    <form className="add-form" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <input list={list} value={name} autoFocus onChange={(e) => setName(e.target.value)} aria-label={label} placeholder="Name" />
      <button type="submit" disabled={!name.trim()}>ADD</button>
    </form>
  );
}

/** Yellow rest bar at the bottom of the workout: countdown, −15, +15, SKIP. Past zero: +time on white. */
export function RestBar2() {
  const { rest, adjustRest, clearRest } = useTimers();
  const now = useNow(!!rest);
  if (!rest) return null;
  const left = (rest.end - now) / 1000;
  return (
    <div className={`wk-rest ${left < 0 ? "over" : ""}`} role="timer" aria-label="Rest">
      <div className="col">
        <span className="lbl">REST{rest.next ? ` · NEXT ${rest.next.toUpperCase()}` : ""}</span>
        <span className="t">{left < 0 ? `+${fmtS(-left)}` : fmtS(Math.ceil(left))}</span>
      </div>
      <button className="rb" onClick={() => adjustRest(-15)}>−15</button>
      <button className="rb" onClick={() => adjustRest(15)}>+15</button>
      <button className="rb skip" onClick={clearRest}>SKIP</button>
    </div>
  );
}
