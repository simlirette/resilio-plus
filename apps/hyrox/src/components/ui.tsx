// Small shared pieces: header with sync dot, bottom sheet, number input, RPE row, rest bar,
// workout clock, coach note, set timer button.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fmtS } from "../lib/dates";
import { workoutSeconds } from "../lib/logs";
import { useNow } from "../lib/timers";
import type { SyncStatus } from "../lib/sync";
import type { SessionLog } from "../lib/types";
import { useApp } from "../state/AppState";
import { useTimers } from "../state/Timers";

const SYNC_TEXT: Record<SyncStatus, string> = {
  ok: "Saved", saving: "Saving…", offline: "Offline · saved on this phone", error: "Not saved · retrying",
};

export function SyncDot() {
  const { sync } = useApp();
  return <span className={`dot ${sync === "ok" ? "ok" : sync === "error" ? "err" : ""}`} role="status">{SYNC_TEXT[sync]}</span>;
}

export function Header({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="top">
      <div><div className="mute">{sub}</div><h1>{title}</h1></div>
      <SyncDot />
    </div>
  );
}

export function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="sheet" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true">{children}</div>
    </div>
  );
}

/** Keeps the typed text while editing ("22." stays "22."), commits a number or null. */
export function NumInput({ value, placeholder, onCommit, decimal = true, className, label }: {
  value: number | null; placeholder?: string | number | null; onCommit: (v: number | null) => void;
  decimal?: boolean; className?: string; label: string;
}) {
  const [text, setText] = useState(value == null ? "" : String(value));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(value == null ? "" : String(value)); }, [value]);
  return (
    <input
      aria-label={label} className={className} inputMode={decimal ? "decimal" : "numeric"} value={text}
      placeholder={placeholder == null ? "—" : String(placeholder)}
      onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; setText(value == null ? "" : String(value)); }}
      onChange={(e) => {
        const t = e.target.value.replace(",", ".");
        setText(t);
        if (t === "") onCommit(null);
        else if (/^\d*\.?\d*$/.test(t) && !Number.isNaN(Number(t))) onCommit(Number(t));
      }}
    />
  );
}

export function Rpe({ value, onPick }: { value: number | null; onPick: (n: number) => void }) {
  return (
    <div className="rpe">
      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
        <button key={n} className={value === n ? "on" : ""} onClick={() => onPick(n)} aria-pressed={value === n}>{n}</button>
      ))}
    </div>
  );
}

/** Rest countdown, full width at the bottom of the workout: −15 / +15 / Skip. When it runs out it
 *  flashes once (CSS) and shows the overtime; the next set's ▶ pulses (Timers.cue). */
export function RestBar() {
  const { rest, adjustRest, clearRest } = useTimers();
  const now = useNow(!!rest);
  if (!rest) return null;
  const left = (rest.end - now) / 1000;
  return (
    <div className={`rest ${left < 0 ? "over" : ""}`} role="timer" aria-label="Rest">
      <span className="t">
        <span className="label">{left < 0 ? "Rest over · go" : "Rest"}</span>
        <span className="num">{left < 0 ? `+${fmtS(-left)}` : fmtS(left)}</span>
      </span>
      <button onClick={() => adjustRest(-15)} aria-label="Rest minus 15 seconds">−15</button>
      <button onClick={() => adjustRest(15)} aria-label="Rest plus 15 seconds">+15</button>
      <button onClick={clearRest}>Skip</button>
    </div>
  );
}

/** Whole-workout seconds, from started_at (right after a locked phone or a backgrounded app).
 *  Stops at Finish (the saved duration). */
export function useWorkoutSeconds(log: SessionLog): { secs: number | null; running: boolean } {
  const running = log.status === "in_progress" && !!log.started_at;
  const now = useNow(running, 1000);
  const secs = log.status === "done" ? (log.payload.duration_seconds ?? workoutSeconds(log)) : workoutSeconds(log, now);
  return { secs, running };
}

/** Coach note: first line visible, tap to read all of it. */
export function CoachNote({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button className={`note ${open ? "open" : ""}`} aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="clamp"><span className="label">Coach</span> {text}</span>
    </button>
  );
}

/** The one control per set / station: ▶ (+ planned time) → ■ running time → ✓ final time.
 *  `next` = the set to do now (orange); `pulse` = rest just ran out. */
export function TimerButton({ done, recorded, planned, running, t0, next, pulse, label, onTap }: {
  done: boolean; recorded: number | null; planned?: number | null; running: boolean; t0: number | null;
  next: boolean; pulse: boolean; label: string; onTap: () => void;
}) {
  const now = useNow(running);
  const text = running && t0 ? `■ ${fmtS((now - t0) / 1000)}`
    : done ? (recorded ? `✓ ${fmtS(recorded)}` : "✓")
    : `▶${planned ? ` ${fmtS(planned)}` : ""}`;
  const state = running ? "running" : done ? "done" : "not started";
  const cls = running ? "run" : done ? "done" : `${next ? "next" : ""} ${pulse ? "pulse" : ""}`;
  return <button className={`tbtn ${cls}`} onClick={onTap} aria-label={`${label} timer, ${state}`}>{text}</button>;
}
