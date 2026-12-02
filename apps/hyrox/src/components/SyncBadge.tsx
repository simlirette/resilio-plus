// Sync badge: a check when everything is on the server, otherwise how many logs are waiting.
// Tap → the waiting list and "Sync now".
import { useState } from "react";
import { outboxLabel } from "../lib/syncview";
import { useApp } from "../state/AppState";
import { Icon } from "./Icon";
import { Sheet2 } from "./workout/parts";

export default function SyncBadge() {
  const { pending, sync, syncNow } = useApp();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const n = pending.length;
  const state = n === 0 && sync === "ok" ? "ok" : sync === "error" ? "err" : sync === "offline" ? "off" : "wait";
  const text = n === 0 ? (sync === "offline" ? "Offline" : "All saved") : `${n} waiting`;
  const go = async () => { setBusy(true); await syncNow(); setBusy(false); };
  return (
    <>
      <button className={`sync-badge ${state}`} aria-label={`Sync: ${text}`} onClick={() => setOpen(true)}>
        {n === 0 && sync !== "offline" ? <Icon name="check" size={18} /> : <span className="n">{n || "!"}</span>}
      </button>
      <Sheet2 open={open} onClose={() => setOpen(false)} label="Sync">
        <div className="sh-head">
          <h2 className="sh-title">{n === 0 ? (sync === "offline" ? "Offline" : "All saved") : `${n} waiting to sync`}</h2>
          <span className="sh-sub">{sync === "offline" ? "Saved on this phone. They upload when you're back online."
            : sync === "error" ? "The last try failed. It keeps retrying." : n ? "Saved on this phone, not on the server yet." : "Everything is on the server."}</span>
        </div>
        {n > 0 && (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {pending.map((e) => { const l = outboxLabel(e); return (
              <div key={e.key} className="did"><div className="r1"><span className="n">{l.title}</span><span className="p">{l.sub}</span></div></div>
            ); })}
          </div>
        )}
        <div className="sh-btns">
          <button className="btn-2" onClick={() => setOpen(false)}>CLOSE</button>
          <button className="btn-1" disabled={busy} onClick={() => void go()}>{busy ? "SYNCING…" : "SYNC NOW"}</button>
        </div>
      </Sheet2>
    </>
  );
}
