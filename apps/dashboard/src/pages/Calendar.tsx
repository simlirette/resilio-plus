import { useEffect, useState } from "react";
import { dayMonth, dayNames, dayNum, monthTitle, shiftMonth } from "../format";
import { useApi } from "../useApi";

interface Row { label: string; value: string }
interface Entry { state: "done" | "missed" | "planned" | "extra"; label: string; title: string; detail: { rows: Row[]; exercises: { title: string; scheme: string }[] } }
interface Day { date: string; in_month: boolean; entries: Entry[] }
interface WeekMeta { end: string; number: number; total: number; phase: string; km: number }
interface CalendarData {
  month: string; today: string; range: { first: string; last: string };
  weeks: { plan: { number: number; km: number } | null; days: Day[] }[];
  week_meta: Record<string, WeekMeta>;
}

const MARK = { done: "✓", missed: "✕", planned: "○", extra: "+" };
const STATE = { done: "Done", missed: "Missed", planned: "Planned", extra: "Not in plan" };

const css = `
.bar{display:flex;align-items:center;gap:12px;padding:22px 0 14px}.bar h1{font-size:24px;font-weight:600;margin:0;min-width:190px}
.bar button{font:inherit;background:none;border:1px solid var(--line);border-radius:6px;padding:3px 10px;cursor:pointer;color:var(--t)}.bar button:hover{background:var(--soft)}.bar button:disabled{color:#bbb;cursor:default;background:none}
.lg{margin-left:auto;display:flex;gap:16px;color:var(--t2);font-size:13px}
.layout{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:32px;align-items:start}
.cal{display:grid;grid-template-columns:62px repeat(7,minmax(0,1fr));border-top:1px solid var(--line);border-left:1px solid var(--line)}
.c{border-right:1px solid var(--line);border-bottom:1px solid var(--line);min-width:0}.hd{padding:6px 8px;color:var(--t2);font-size:13px}
.wk{padding:8px;color:var(--t2);font-size:12px;line-height:1.3}.wk b{display:block;color:var(--t);font-weight:600;font-size:13px}
.dayc{min-height:104px;padding:6px 7px;cursor:pointer;border-right:1px solid var(--line);border-bottom:1px solid var(--line);min-width:0}
.dayc:hover{background:#fafafa}.dayc:focus-visible{outline:2px solid var(--t);outline-offset:-2px}.dayc.out .n{color:#c4c4c4}.dayc.now{background:var(--soft)}.dayc.sel{box-shadow:inset 0 0 0 2px var(--t)}
.n{font-size:13px;color:var(--t2);margin-bottom:4px}.now .n{color:var(--t);font-weight:600}
.e{display:flex;gap:4px;align-items:baseline;white-space:nowrap;font-size:13px;line-height:1.3;margin-bottom:3px;overflow:hidden}.e.planned{color:var(--t2)}.e.missed{color:var(--r-text)}.e i{font-style:normal;flex:none;width:10px;font-size:12px}.e.done i{color:var(--g-text)}
.side h2{font-size:18px}.card{border-top:1px solid var(--line);padding:12px 0}.card h3{font-size:15px;font-weight:600;margin:0 0 2px}.st{font-size:13px;color:var(--t2);margin:0 0 8px}.st.done{color:var(--g-text)}.st.missed{color:var(--r-text)}
dl{display:grid;grid-template-columns:auto 1fr;gap:3px 14px;margin:0;font-size:14px}dt{color:var(--t2)}dd{margin:0;text-align:right}
.exs{list-style:none;margin:8px 0 0;padding:0;font-size:14px}.exs li{display:flex;justify-content:space-between;gap:12px;padding:2px 0}.exs span{color:var(--t2);white-space:nowrap}`;

export function Calendar() {
  const [month, setMonth] = useState<string | null>(null);
  const { data, error } = useApi<CalendarData>(month ? `/api/calendar?month=${month}` : "/api/calendar");
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => { if (data && !selected) setSelected(data.today); }, [data, selected]);
  if (error) return <p className="notice">{error}</p>;
  if (!data) return <p className="notice">Loading</p>;

  const allDays = data.weeks.flatMap((w) => w.days);
  const day = allDays.find((d) => d.date === selected);
  const meta = selected ? Object.entries(data.week_meta).find(([start, w]) => start <= selected && selected <= w.end)?.[1] : undefined;
  const open = (date: string) => setSelected(date);
  const weekIsEmpty = data.weeks.find((w) => w.days.some((d) => d.date === selected))?.days.every((d) => d.entries.length === 0);

  return (
    <>
      <style>{css}</style>
      <div className="bar">
        <h1>{monthTitle(data.month)}</h1>
        <button aria-label="Previous month" disabled={data.month <= data.range.first} onClick={() => setMonth(shiftMonth(data.month, -1))}>‹</button>
        <button aria-label="Next month" disabled={data.month >= data.range.last} onClick={() => setMonth(shiftMonth(data.month, 1))}>›</button>
        <button onClick={() => { setMonth(data.today.slice(0, 7)); setSelected(data.today); }}>Today</button>
        <div className="lg"><span><span style={{ color: "var(--g-text)" }}>✓</span> Done</span><span><span style={{ color: "var(--r-text)" }}>✕</span> Missed</span><span>○ Planned</span><span>+ Not in plan</span></div>
      </div>
      <div className="layout">
        <div className="cal">
          <div className="c hd" />
          {dayNames.map((n) => <div key={n} className="c hd">{n}</div>)}
          {data.weeks.map((week) => (
            <div key={week.days[0].date} style={{ display: "contents" }}>
              <div className="c wk">{week.plan && <><b>W{week.plan.number}</b>{week.plan.km} km</>}</div>
              {week.days.map((d) => (
                <div key={d.date} role="button" tabIndex={0} aria-label={d.date}
                  className={["dayc", d.in_month ? "" : "out", d.date === data.today ? "now" : "", d.date === selected ? "sel" : ""].join(" ")}
                  onClick={() => open(d.date)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(d.date); } }}>
                  <div className="n">{dayNum(d.date)}</div>
                  {d.entries.map((entry, i) => <div key={i} className={`e ${entry.state}`}><i>{MARK[entry.state]}</i><span>{entry.label}</span></div>)}
                </div>
              ))}
            </div>
          ))}
        </div>
        <aside className="side">
          {selected && <h2>{dayMonth(selected)}</h2>}
          <p className="lbl" style={{ marginBottom: 14 }}>{meta ? `Week ${meta.number} of ${meta.total} · ${meta.phase[0].toUpperCase()}${meta.phase.slice(1)}` : "Outside the plan"}</p>
          {day && day.entries.length === 0 && (
            <div className="card"><p className="lbl">{meta && weekIsEmpty && selected! > data.today ? `Sessions not set yet. Week target: ${meta.km} km.` : "Nothing planned or logged."}</p></div>
          )}
          {!day && <div className="card"><p className="lbl">Select a day in this month.</p></div>}
          {day?.entries.map((entry, i) => (
            <div key={i} className="card">
              <h3>{entry.title}</h3>
              <p className={`st ${entry.state}`}>{STATE[entry.state]}</p>
              {entry.detail.rows.length > 0 && <dl>{entry.detail.rows.map((r) => <div key={r.label + r.value} style={{ display: "contents" }}><dt>{r.label}</dt><dd>{r.value}</dd></div>)}</dl>}
              {entry.detail.exercises.length > 0 && <ul className="exs">{entry.detail.exercises.map((x) => <li key={x.title}>{x.title}<span>{x.scheme}</span></li>)}</ul>}
            </div>
          ))}
        </aside>
      </div>
    </>
  );
}
