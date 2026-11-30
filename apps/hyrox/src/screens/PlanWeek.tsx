import { addDays, cap, dayLabel } from "../lib/dates";
import { sessionsOn, statusOf, weekProgress } from "../lib/plan";
import type { SessionRef } from "../lib/types";
import { Header } from "../components/ui";
import { StatusPill } from "../components/SessionCard";
import { useApp } from "../state/AppState";
import { NoPlan } from "./Today";

export default function PlanWeek({ today, week, setWeek, onOpen }: {
  today: string; week: number; setWeek: (i: number) => void; onOpen: (s: SessionRef) => void;
}) {
  const { plan, logs } = useApp();
  if (!plan || !plan.weeks.length) return <><Header title="Plan" sub="Week view" /><NoPlan /></>;
  const i = Math.min(Math.max(week, 0), plan.weeks.length - 1);
  const w = plan.weeks[i];
  const { planned, done } = weekProgress(w, logs);
  const days = Array.from({ length: 7 }, (_, d) => addDays(w.start_date, d));
  return (
    <>
      <Header title={`Week ${w.week_number}`} sub={`${cap(w.phase)}${w.is_recovery_week ? " · recovery" : ""} · ${dayLabel(w.start_date)} – ${dayLabel(w.end_date)}`} />
      <div className="week">
        <button onClick={() => setWeek(i - 1)} disabled={i === 0} aria-label="Previous week">‹ Prev</button>
        <span className="mute" style={{ textAlign: "center" }}>
          {planned ? `${done} / ${planned} done · ` : ""}{w.target_volume_km != null ? `${w.target_volume_km} km target` : ""}
        </span>
        <button onClick={() => setWeek(i + 1)} disabled={i >= plan.weeks.length - 1} aria-label="Next week">Next ›</button>
      </div>
      {planned ? (
        <div className="card">
          {days.map((d) => {
            const ss = sessionsOn(plan, logs, d);
            return (
              <div key={d} className={`day ${d === today ? "today" : ""}`}>
                <b>{dayLabel(d)}</b>
                {ss.length ? ss.map((s) => (
                  <button key={s.id} className="item" onClick={() => onOpen(s)}>
                    <span>{s.title}</span><StatusPill status={statusOf(s, logs, today)} />
                  </button>
                )) : <div className="mute">Rest</div>}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card empty">Not generated yet. The coach fills this week on the Sunday before.
          {w.notes && <><br /><span className="mute">{w.notes}</span></>}
        </div>
      )}
      {planned > 0 && w.notes && <p className="mute">{w.notes}</p>}
    </>
  );
}
