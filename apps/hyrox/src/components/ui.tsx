// Small shared pieces: header with sync dot, bottom sheet, number input, RPE row.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { rpeBand } from "../lib/rpe";
import type { SyncStatus } from "../lib/sync";
import { useApp } from "../state/AppState";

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
    <>
      <div className="rpe">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button key={n} data-band={rpeBand(n)!.band} className={value === n ? "on" : ""} onClick={() => onPick(n)} aria-pressed={value === n}
            aria-label={`RPE ${n}, ${rpeBand(n)!.word}`}>{n}</button>
        ))}
      </div>
      <div className="mute" style={{ marginTop: 4 }}>{rpeBand(value)?.word ?? "Easy 1–3 · Moderate 4–6 · Hard 7–8 · All out 9–10"}</div>
    </>
  );
}
