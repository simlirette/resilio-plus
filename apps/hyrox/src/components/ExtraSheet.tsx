// 09 "+ Log an extra session": LIFTING or HYROX (selected = yellow border), CANCEL / START.
import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { Sheet2 } from "./workout/parts";

export default function ExtraSheet({ open, onClose, onStart }: { open: boolean; onClose: () => void; onStart: (k: "strength" | "hyrox") => void }) {
  const [kind, setKind] = useState<"strength" | "hyrox">("strength");
  useEffect(() => { if (open) setKind("strength"); }, [open]);
  return (
    <Sheet2 open={open} onClose={onClose} label="Log an extra session">
      <div className="sh-head">
        <h2 className="sh-title">Extra session</h2>
        <span className="sh-sub">Something the plan didn't include. The coach sees it on Sunday.</span>
      </div>
      <div className="kinds2" role="radiogroup" aria-label="Session type">
        <button role="radio" aria-checked={kind === "strength"} onClick={() => setKind("strength")}>
          <Icon name="dumbbell" size={30} />
          <span className="lab"><b>LIFTING</b><span>Add exercises as you go</span></span>
        </button>
        <button role="radio" aria-checked={kind === "hyrox"} onClick={() => setKind("hyrox")}>
          <span aria-hidden="true" className="h34">H</span>
          <span className="lab"><b>HYROX</b><span>Pick stations and rounds</span></span>
        </button>
      </div>
      <div className="run-note">
        <Icon name="shoe" size={20} color="var(--text-3)" />
        <span>Extra runs aren't logged here: record them on your Forerunner.</span>
      </div>
      <div className="sh-btns">
        <button className="btn-2" onClick={onClose}>CANCEL</button>
        <button className="btn-1" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }} onClick={() => onStart(kind)}>
          <Icon name="start" size={16} color="var(--on-accent)" />START
        </button>
      </div>
    </Sheet2>
  );
}
