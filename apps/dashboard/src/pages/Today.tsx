import type { ReadError, Ring as RingData } from "../api";
import { Ring } from "../components/Ring";
import { Section } from "../components/Section";
import { GoalChart, type Goal } from "../components/GoalChart";
import { StepsChart, type StepsDay } from "../components/StepsChart";
import { clock, dayLong, dayMonth, dayShort, fullDate, updatedAt } from "../format";
import { useApi } from "../useApi";

interface Week { number: number; total: number; km: number; days: { date: string; is_today: boolean; items: { label: string; detail: string }[] }[] }
interface TodayData {
  date: string;
  plan_missing: boolean;
  session: { label: string; next: { label: string; date: string; time: string | null } | null };
  steps: StepsDay[] | ReadError;
  goal: Goal | ReadError | null;
  rings: RingData[] | ReadError;
  week: Week | null;
  updated_at: string | ReadError | null;
}

const css = `
.today-top{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:48px}
.call{font-size:44px;font-weight:600;line-height:1.15;margin:4px 0 10px}
.goalh{display:flex;justify-content:space-between;align-items:baseline;gap:16px}.gt{font-size:28px;font-weight:600;line-height:1.2;margin:2px 0 0}.gr{text-align:right;color:var(--t2)}.gr b{display:block;color:var(--t);font-weight:600}
.rings4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:24px}
.wh{display:flex;justify-content:space-between;margin-bottom:12px}.wh b{font-weight:600}
.week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px}.day{padding:10px 12px;border-radius:6px;min-height:118px}.day.now{background:var(--soft)}
.dn{color:var(--t2);font-size:13px;margin-bottom:8px}.day.now .dn{color:var(--t);font-weight:600}.it{margin-bottom:8px}.rest{color:var(--t2)}
.foot{padding-top:14px;color:var(--t2);font-size:13px;display:flex;gap:20px}.foot a{color:inherit;margin-left:auto}`;

export function Today() {
  const { data, error } = useApi<TodayData>("/api/today");
  if (error) return <p className="notice">{error}</p>;
  if (!data) return <p className="notice">Loading</p>;
  const next = data.session.next;
  const updated = typeof data.updated_at === "string" ? data.updated_at : null;
  return (
    <>
      <style>{css}</style>
      <section className="block today-top">
        <div>
          <p className="lbl">{dayLong(data.date)}</p>
          <p className="call">{data.plan_missing ? "No plan" : data.session.label}</p>
          {next && <p style={{ margin: 0 }}><span className="lbl" style={{ display: "inline" }}>Next:</span> {next.label}, {dayMonth(next.date)}{next.time ? `, ${next.time}` : ""}</p>}
          <Section<StepsDay[]> value={data.steps}>
            {(steps) => <StepsChart days={steps} today={data.date} />}
          </Section>
        </div>
        <div>
          <Section<Goal> value={data.goal} empty="No goal set">
            {(goal) => (
              <>
                <div className="goalh">
                  <div><p className="lbl">Goal</p><p className="gt">{goal.title}</p></div>
                  <div className="gr">{goal.now_seconds && <b>Now {clock(goal.now_seconds)}</b>}{fullDate(goal.target_date)} · {goal.days_left} days</div>
                </div>
                <GoalChart goal={goal} today={data.date} />
              </>
            )}
          </Section>
        </div>
      </section>
      <section className="block">
        <Section<RingData[]> value={data.rings}>
          {(rings) => <div className="rings4">{rings.map((r) => <Ring key={r.name} ring={r} />)}</div>}
        </Section>
      </section>
      <section className="block">
        <Section<Week> value={data.week} empty="No week in the plan for today">
          {(week) => (
            <>
              <div className="wh"><b>Week {week.number} of {week.total}</b><span className="lbl">{week.km} km</span></div>
              <div className="week">
                {week.days.map((day) => (
                  <div key={day.date} className={day.is_today ? "day now" : "day"}>
                    <div className="dn">{dayShort(day.date)}</div>
                    {day.items.length === 0 && <div className="rest">Rest</div>}
                    {day.items.map((item) => <div className="it" key={item.label}>{item.label}<small>{item.detail}</small></div>)}
                  </div>
                ))}
              </div>
            </>
          )}
        </Section>
      </section>
      <div className="foot">{updated && <span>Updated {updatedAt(updated)}</span>}<a href="#/sources">Sources</a></div>
    </>
  );
}
