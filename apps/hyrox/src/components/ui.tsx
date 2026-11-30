// Small shared pieces: header with sync dot, bottom sheet, number input, RPE row, rest bar.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fmtS } from "../lib/dates";
import { useNow } from "../lib/timers";
import type { SyncStatus } from "../lib/sync";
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

export function RestBar() {
  const { rest, adjustRest, clearRest } = useTimers();
  const now = useNow(!!rest);
  if (!rest) return null;
  const left = (rest.end - now) / 1000;
  return (
    <div className={`rest ${left < 0 ? "over" : ""}`}>
      <span className="t">{left < 0 ? `+${fmtS(-left)}` : `Rest ${fmtS(left)}`}</span>
      <button onClick={() => adjustRest(-15)}>−15</button>
      <button onClick={() => adjustRest(15)}>+15</button>
      <button onClick={clearRest}>Skip</button>
    </div>
  );
}

/** Stopwatch button: shows the running time, the recorded time, or ▶ + target. */
export function StopwatchButton({ running, t0, recorded, target, onToggle, label }: {
  running: boolean; t0: number | null; recorded: number | null; target?: number | null; onToggle: () => void; label: string;
}) {
  const now = useNow(running);
  const text = running && t0 ? fmtS((now - t0) / 1000) : recorded ? fmtS(recorded) : target ? `▶ ${fmtS(target)}` : "▶";
  return <button className={`sw ${running ? "run" : ""}`} onClick={onToggle} aria-label={label}>{text}</button>;
}
