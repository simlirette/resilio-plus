import { dayLabel } from "../lib/dates";
import { historyList, logSummary } from "../lib/history";
import { Header } from "../components/ui";
import { StatusPill } from "../components/SessionCard";
import { useApp } from "../state/AppState";

export default function History({ onOpenLog }: { onOpenLog: (id: string) => void }) {
  const { logs } = useApp();
  const list = historyList(logs);
  return (
    <>
      <Header title="History" sub="Your logged sessions" />
      {list.length ? list.map((l) => {
        const sum = [logSummary(l), l.rpe ? `RPE ${l.rpe}` : "", l.flag_for_coach ? "flagged" : ""].filter(Boolean).join(" · ");
        return (
          <div className="card" key={l.id}>
            <button className="item" onClick={() => onOpenLog(l.id)}>
              <div>
                <div className="tag">{dayLabel(l.date)}{l.source === "hevy" ? " · Hevy" : ""}</div>
                <b>{l.title}</b>
                <div className="mute">{sum}</div>
              </div>
              <StatusPill status={l.status} />
            </button>
          </div>
        );
      }) : <div className="card empty">Nothing logged yet.</div>}
    </>
  );
}
