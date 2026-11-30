import { cap } from "../lib/dates";
import { sessionSubtitle, STATUS_CLASS, STATUS_LABEL, statusOf, type DisplayStatus } from "../lib/plan";
import type { SessionRef } from "../lib/types";
import { useApp } from "../state/AppState";

export function StatusPill({ status }: { status: DisplayStatus }) {
  return <span className={`st ${STATUS_CLASS[status] ?? ""}`}>{STATUS_LABEL[status]}</span>;
}

export function SessionCard({ s, today, big, onOpen, onMissed }: {
  s: SessionRef; today: string; big?: boolean; onOpen: (s: SessionRef, start?: boolean) => void; onMissed: (s: SessionRef) => void;
}) {
  const { logs } = useApp();
  const st = statusOf(s, logs, today);
  const action = st === "done" ? "View" : st === "in_progress" ? "Resume" : st === "missed" ? "View" : s.kind === "run" ? "Log run" : "Start";
  const notes = big ? (s.planned?.notes as string | null | undefined) : null;
  return (
    <div className="card">
      <div className="sess">
        <div>
          <div className="tag">{cap(s.kind === "strength" ? "lifting" : s.kind === "hyrox" ? "HYROX" : s.kind)}{s.time ? ` · ${s.time}` : ""}</div>
          <div style={{ fontWeight: 600, fontSize: 18 }}>{s.title}</div>
          <div className="mute">{sessionSubtitle(s)}</div>
        </div>
        <StatusPill status={st} />
      </div>
      {notes && <div className="note">{notes}</div>}
      <div className="row">
        <button className={st === "done" || st === "missed" ? "" : "btn"} onClick={() => onOpen(s, action === "Start")}>{action}</button>
        {st !== "done" && st !== "missed" && <button onClick={() => onMissed(s)}>Missed</button>}
      </div>
    </div>
  );
}
