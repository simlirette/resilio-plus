// One window for the app's sheets (scores 02-03, profile 06-09): a sheet over a dark scrim, X on the left, title in the
// centre. `short`: sized to its content at the bottom and kept above the phone's keyboard (age, weight, injuries).
// Closes with X, a tap on the scrim and Escape. Focus moves in, stays in, and goes back to what opened it on close.
import { useEffect, useRef, useState, type ReactNode } from "react";

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/** Height of the on-screen keyboard (iOS keeps fixed elements under it; visualViewport says how much is hidden). */
function useKeyboardInset(on: boolean): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!on || !vv) return;
    const update = () => setInset(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => { vv.removeEventListener("resize", update); vv.removeEventListener("scroll", update); };
  }, [on]);
  return inset;
}

export default function WindowSheet({ title, onClose, short, children }: {
  title: string; onClose: () => void; short?: boolean; children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const keyboard = useKeyboardInset(!!short);

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    const first = panel.current?.querySelector<HTMLElement>("[data-autofocus]") ?? panel.current?.querySelector<HTMLElement>(".scw-x");
    first?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); close.current(); return; }
      if (e.key !== "Tab" || !panel.current) return;
      const all = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => !x.hasAttribute("disabled"));
      if (!all.length) return;
      const a = all[0], z = all[all.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener("keydown", key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", key);
      document.body.style.overflow = overflow;
      back?.focus();
    };
  }, []);

  return (
    <div className="scw-scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`scw${short ? " short" : ""}`} role="dialog" aria-modal="true" aria-label={title} ref={panel}
        style={short && keyboard ? { bottom: keyboard } : undefined}>
        <div className="scw-head">
          <button className="scw-x" aria-label="Close" onClick={onClose}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg>
          </button>
          <h1>{title.toUpperCase()}</h1>
        </div>
        {children}
      </div>
    </div>
  );
}
