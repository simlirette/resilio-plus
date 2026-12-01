// 13 ✎ note about the app: shows the screen it was opened on, saves to app_feedback, never sent to the coach.
import { useEffect, useState } from "react";
import { useApp } from "../state/AppState";
import { Sheet2 } from "./workout/parts";

export default function AppNoteSheet({ open, on, onClose }: { open: boolean; on: string; onClose: () => void }) {
  const { feedback } = useApp();
  const [text, setText] = useState("");
  useEffect(() => { if (open) setText(""); }, [open]);
  const save = () => {
    const t = text.trim();
    if (t) feedback(t, on);
    onClose();
  };
  return (
    <Sheet2 open={open} onClose={onClose} label="Note about the app" tight>
      <div className="sh-head">
        <h2 className="sh-title">Note about the app</h2>
        <span className="sh-sub">An idea or a bug, for the next build. Not sent to the coach.</span>
      </div>
      <span className="chip-on">On: {on}</span>
      <label style={{ display: "flex" }}>
        <span className="sr">Note</span>
        <textarea className="ta focus" style={{ width: "100%" }} placeholder="e.g. rest timer should start by itself"
          value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="sh-btns">
        <button className="btn-2" onClick={onClose}>CANCEL</button>
        <button className="btn-1" onClick={save}>SAVE NOTE</button>
      </div>
    </Sheet2>
  );
}
