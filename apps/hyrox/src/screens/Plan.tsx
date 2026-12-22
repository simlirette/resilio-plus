// 03 Plan: WEEK / MONTH. Week = block strip, week nav, day rows. Month = month grid, tap a day → its sessions.
import { addDays, parseIso } from "../lib/dates";
import { movedLine } from "../lib/overrides";
import { currentPhase, sessionsOn, statusOf } from "../lib/plan";
import {
  blockStrip, blockWeek, dayTitle, generatedThrough, isKey, monthCells, monthTitle, sessionMeta, sessionResult, shiftMonth,
  sortDay, weekSummary,
} from "../lib/planview";
import type { Plan as PlanT, SessionRef } from "../lib/types";
import { Icon, KindIcon } from "../components/Icon";
import { useApp } from "../state/AppState";
import { NoPlan } from "./Today";

export interface PlanUi { view: "week" | "month"; week: number; month: string; day: string }

const DOW = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];

function Row({ s, today, chevron, onOpen }: { s: SessionRef; today: string; chevron?: boolean; onOpen: () => void }) {
  const { logs } = useApp();
  const st = statusOf(s, logs, today);
  const done = st === "done";
  const res = sessionResult(s, logs);
  const note = st === "missed" ? logs[s.logId]?.notes : "";
  return (
    <button className={`prow ${chevron ? "lg" : ""} ${isKey(s) ? "key" : ""} ${done ? "done" : ""}`} onClick={onOpen}>
      <KindIcon kind={s.kind} size={18} color={done ? "var(--text-4)" : "var(--text-2)"} />
      <span className="tx"><span className="tt">{s.title}</span><span className="mt">{note ? `Missed · ${note}` : sessionMeta(s)}</span>
        {s.movedFrom && <span className="mt moved-line">{movedLine(s)}</span>}</span>
      {isKey(s) && <span className="keytag">KEY</span>}
      {!chevron && res && <span className={`res ${st === "in_progress" ? "now" : ""}`}>{res}</span>}
      {chevron && <Icon name="chevron-right" size={16} color="var(--text-4)" />}
    </button>
  );
}

const notPlannedYet = "Not planned yet. The coach adds this week on the Sunday before.";

function WeekView({ plan, ui, set, today, onDetail }: { plan: PlanT; ui: PlanUi; set: (p: Partial<PlanUi>) => void; today: string; onDetail: (s: SessionRef) => void }) {
  const { logs } = useApp();
  const i = Math.min(Math.max(ui.week, 0), plan.weeks.length - 1);
  const w = plan.weeks[i];
  const sum = weekSummary(plan, i, logs);
  const strip = blockStrip(plan, w.start_date);
  return (
    <>
      <div className="strip20">
        <div className="bars" aria-hidden="true">{strip.bars.map((b, n) => <div key={n} className={b.state} style={{ height: b.h }} />)}</div>
        <div className="labels">{strip.labels.map((l) => <span key={l.label} className={l.current ? "on" : ""} style={{ flex: l.weeks }}>{l.label}</span>)}</div>
      </div>
      <div className="wnav">
        <button className="nav-btn" aria-label="Previous week" disabled={i === 0} onClick={() => set({ week: i - 1 })}><Icon name="chevron-left" size={18} /></button>
        <div className="mid"><h2 className="t">{sum.title}</h2>
          <span className="s">{sum.range}{sum.generated ? ` · ${sum.done} / ${sum.planned} done · ${sum.km}` : ""}</span></div>
        <button className="nav-btn" aria-label="Next week" disabled={i >= plan.weeks.length - 1} onClick={() => set({ week: i + 1 })}><Icon name="chevron-right" size={18} /></button>
      </div>
      {sum.shown ? (
        <div className="days">
          {Array.from({ length: 7 }, (_, d) => {
            const date = addDays(w.start_date, d);
            const ss = sortDay(sessionsOn(plan, logs, date));
            return (
              <div key={date} className={`dayrow ${date === today ? "today" : ""}`}>
                <div className="dl"><span className="dw">{DOW[d]}</span><span className="dn">{parseIso(date).getDate()}</span></div>
                <div className="ss">
                  {ss.map((s) => <Row key={s.id} s={s} today={today} onOpen={() => onDetail(s)} />)}
                  {!ss.length && <span className="rest">Rest</span>}
                </div>
              </div>
            );
          })}
        </div>
      ) : <span className="empty-note">{notPlannedYet}</span>}
    </>
  );
}

function MonthView({ plan, ui, set, today, onDetail }: { plan: PlanT; ui: PlanUi; set: (p: Partial<PlanUi>) => void; today: string; onDetail: (s: SessionRef) => void }) {
  const { logs } = useApp();
  const cells = monthCells(plan, logs, ui.month);
  const g = generatedThrough(plan);
  const lastGenerated = plan.weeks.find((w) => w.week_number === g)?.end_date ?? "";
  const daySessions = sortDay(sessionsOn(plan, logs, ui.day));
  return (
    <>
      <div className="wnav plain">
        <button className="nav-btn" aria-label="Previous month" onClick={() => set({ month: shiftMonth(ui.month, -1) })}><Icon name="chevron-left" size={18} /></button>
        <h2 className="t month">{monthTitle(ui.month)}</h2>
        <button className="nav-btn" aria-label="Next month" onClick={() => set({ month: shiftMonth(ui.month, 1) })}><Icon name="chevron-right" size={18} /></button>
      </div>
      <div className="mgrid">
        {["M", "T", "W", "T", "F", "S", "S"].map((h, n) => <span key={n} className="h">{h}</span>)}
        {cells.map((c) => (
          <button key={c.date} aria-label={`${dayTitle(c.date)}, ${c.kinds.length} session${c.kinds.length === 1 ? "" : "s"}`}
            aria-pressed={c.date === ui.day}
            className={`mcell ${c.inMonth ? "" : "out"} ${c.date === ui.day ? "sel" : ""} ${c.date === today ? "today" : ""}`}
            onClick={() => set({ day: c.date })}>
            <span className="num">{c.num}</span>
            <span className="ks" aria-hidden="true">{c.kinds.map((k, n) => <KindIcon key={n} kind={k} size={13} color={c.allDone ? "var(--text-4)" : "var(--text-2)"} />)}</span>
          </button>
        ))}
      </div>
      <div className="legend">
        <span><KindIcon kind="run" size={14} color="var(--text-3)" />Run</span>
        <span><KindIcon kind="strength" size={14} color="var(--text-3)" />Lifting</span>
        <span><KindIcon kind="hyrox" size={14} color="var(--text-3)" />HYROX</span>
        {g < plan.weeks.length && <span className="push">Weeks {g + 1}+ arrive each Sunday</span>}
      </div>
      <div className="dayblock">
        <h3 className="t">{dayTitle(ui.day)}</h3>
        {daySessions.map((s) => <Row key={s.id} s={s} today={today} chevron onOpen={() => onDetail(s)} />)}
        {!daySessions.length && <span className="empty-note">{ui.day <= lastGenerated ? "Rest day" : notPlannedYet}</span>}
      </div>
    </>
  );
}

export default function Plan({ today, ui, setUi, onDetail, onNew }: {
  today: string; ui: PlanUi; setUi: (p: Partial<PlanUi>) => void; onDetail: (s: SessionRef) => void;
  /** "+ New session", PLAN opening on the day selected (today when it is past). */
  onNew: (day: string) => void;
}) {
  const { plan } = useApp();
  if (!plan || !plan.weeks.length) return <div className="scr plan"><h1 className="scr-title">PLAN</h1><NoPlan /></div>;
  const ph = currentPhase(plan, today);
  const total = plan.phases.reduce((a, p) => a + p.weeks, 0) || plan.weeks.length;
  return (
    <div className="scr plan">
      <div className="head-row" style={{ alignItems: "center" }}>
        <div className="head-col"><h1 className="scr-title">PLAN</h1>
          <span className="scr-sub">{ph.phase.charAt(0).toUpperCase() + ph.phase.slice(1)} · week {blockWeek(plan, today)} of {total}</span></div>
        <div className="seg" role="group" aria-label="View">
          <button aria-pressed={ui.view === "week"} onClick={() => setUi({ view: "week" })}>WEEK</button>
          <button aria-pressed={ui.view === "month"} onClick={() => setUi({ view: "month" })}>MONTH</button>
        </div>
      </div>
      {ui.view === "week"
        ? <WeekView plan={plan} ui={ui} set={setUi} today={today} onDetail={onDetail} />
        : <MonthView plan={plan} ui={ui} set={setUi} today={today} onDetail={onDetail} />}
      <button className="dashed lg" onClick={() => onNew(ui.day < today ? today : ui.day)}>+ New session</button>
    </div>
  );
}
