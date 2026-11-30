import { addDays, cap, dayLabel, daysBetween } from "../lib/dates";
import { currentPhase, sessionsOn, weekIndexOf } from "../lib/plan";
import type { Plan, SessionRef } from "../lib/types";
import { Header } from "../components/ui";
import { SessionCard } from "../components/SessionCard";
import { useApp } from "../state/AppState";

function GoalBox({ plan, today }: { plan: Plan; today: string }) {
  const days = daysBetween(today, plan.goal.target_date);
  const ph = currentPhase(plan, today);
  const wi = weekIndexOf(plan, today);
  return (
    <>
      <div className="goal">
        <span className="big">{Math.max(0, days)}</span>
        <b>days to HYROX{plan.goal.target_time ? ` · target ${plan.goal.target_time}` : ""}</b>
        <small>{cap(ph.phase)} block until {dayLabel(ph.end_date)}{wi >= 0 ? ` · week ${plan.weeks[wi].week_number} of ${plan.weeks.length}` : ""}</small>
      </div>
      <div className="phase" aria-hidden="true">
        {plan.phases.map((p) => <div key={p.phase + p.start_date} style={{ flex: p.weeks }} className={p === ph ? "on" : ""} />)}
      </div>
      <div className="mute" style={{ display: "flex", justifyContent: "space-between" }}>
        {plan.phases.map((p) => <span key={p.phase + p.start_date}>{cap(p.phase)}</span>)}
      </div>
    </>
  );
}

export function NoPlan() {
  const { loaded, refresh } = useApp();
  return (
    <div className="card empty">
      {loaded ? <>No plan on this phone yet. It loads once you're online.<div className="row"><button onClick={() => void refresh()}>Try again</button></div></> : "Loading your plan…"}
    </div>
  );
}

export default function Today({ today, onOpen, onMissed, onExtra }: {
  today: string; onOpen: (s: SessionRef, start?: boolean) => void; onMissed: (s: SessionRef) => void; onExtra: () => void;
}) {
  const { plan, logs } = useApp();
  if (!plan) return <><Header title={dayLabel(today)} sub="Today" /><NoPlan /></>;
  const list = sessionsOn(plan, logs, today);
  const tomorrow = sessionsOn(plan, logs, addDays(today, 1));
  return (
    <>
      <Header title={dayLabel(today)} sub="Today" />
      <GoalBox plan={plan} today={today} />
      {list.length
        ? list.map((s) => <SessionCard key={s.id} s={s} today={today} big onOpen={onOpen} onMissed={onMissed} />)
        : <div className="card empty">Rest day. Nothing planned today.</div>}
      <div className="row"><button onClick={onExtra}>+ Log an extra session</button></div>
      {tomorrow.length > 0 && (
        <>
          <h2>Tomorrow</h2>
          {tomorrow.map((s) => (
            <button key={s.id} className="item" onClick={() => onOpen(s)}>
              <span>{s.title}</span><span className="mute">{s.time ?? ""}</span>
            </button>
          ))}
        </>
      )}
    </>
  );
}
