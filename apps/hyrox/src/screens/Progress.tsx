// 05 Progress: this week (sessions, run km), run km per week, key lifts (→ 11), HYROX station tests.
import { useMemo } from "react";
import { fmtS, shortDate } from "../lib/dates";
import { daysTrained, groupLabel, muscleOf, setsByMuscle, weekStreak } from "../lib/consistency";
import { signedTime, stationBoard, trendTone, type BoardRow } from "../lib/stations";
import { keyLifts, runWeeks } from "../lib/logview";
import { currentPhase, logIdFor, weekIndexOf, weekSessions } from "../lib/plan";
import { blockWeek, runKm } from "../lib/planview";
import { useApp } from "../state/AppState";
import { useBank } from "../state/useBank";
import { NoPlan } from "./Today";

export default function Progress({ today, onLift, onStation }: { today: string; onLift: (templateId: string) => void; onStation: (row: BoardRow) => void }) {
  const { plan, logs } = useApp();
  const bank = useBank();
  const muscle = useMemo(() => muscleOf(bank), [bank]);
  if (!plan) return <div className="scr prog"><h1 className="scr-title">PROGRESS</h1><NoPlan /></div>;
  const wi = weekIndexOf(plan, today);
  const week = wi >= 0 ? plan.weeks[wi] : null;
  const sessions = week ? weekSessions(week) : [];
  const done = sessions.map((x) => logs[logIdFor(x.id)]?.status === "done" && !logs[logIdFor(x.id)]?.deleted);
  const km = week ? runKm(week, logs) : { actual: null, planned: null };
  const weeks = runWeeks(logs, today);
  const max = Math.max(1, km.planned ?? 0, ...weeks.map((w) => w.km ?? 0));
  const H = 104;
  const ph = currentPhase(plan, today);
  const total = plan.phases.reduce((a, p) => a + p.weeks, 0) || plan.weeks.length;
  const lifts = keyLifts(logs, today);
  const anyRun = weeks.some((w) => w.km != null);
  const streak = weekStreak(logs, plan, today);
  const trained = daysTrained(logs, today);
  const muscles = setsByMuscle(logs, today, muscle);
  const board = stationBoard(logs, plan, today);

  return (
    <div className="scr prog">
      <div className="head-col"><h1 className="scr-title">PROGRESS</h1>
        <span className="scr-sub" style={{ fontSize: 14 }}>{ph.phase.charAt(0).toUpperCase() + ph.phase.slice(1)} block · week {blockWeek(plan, today)} of {total}</span></div>

      <section className="pcards" aria-label="Consistency">
        <div className="pcard">
          <span className="k">WEEK STREAK</span>
          <span className={`v ${streak ? "" : "none"}`}>{streak}<small> {streak === 1 ? "week" : "weeks"}</small></span>
          <span className="foot">Weeks with most of the plan done. This week counts once it is.</span>
        </div>
        <div className="pcard">
          <span className="k">DAYS TRAINED</span>
          <span className="v">{trained.count}<small> / 7</small></span>
          <div className="dots" aria-hidden="true">{trained.days.map((d, i) => <div key={i} className={d ? "on" : ""} />)}</div>
        </div>
      </section>

      <section className="pcards" aria-label="This week">
        <div className="pcard">
          <span className="k">SESSIONS THIS WEEK</span>
          <span className="v">{done.filter(Boolean).length}<small> / {sessions.length}</small></span>
          <div className="dots" aria-hidden="true">{done.map((d, i) => <div key={i} className={d ? "on" : ""} />)}</div>
        </div>
        <div className="pcard">
          <span className="k">RUN THIS WEEK</span>
          <span className={`v ${km.actual == null ? "none" : ""}`}>{km.actual ?? "—"}{km.planned != null && <small> / {km.planned} km</small>}</span>
          <div className="bar" aria-hidden="true"><div style={{ width: `${km.planned && km.actual ? Math.min(100, (km.actual / km.planned) * 100) : 0}%` }} /></div>
        </div>
      </section>

      <section className="psec" aria-label="Run km per week">
        <h2 className="bar-t">RUN KM PER WEEK</h2>
        {!anyRun && <span className="lead">No runs logged in the last {weeks.length} weeks. Runs from your watch show here once Strava sync arrives.</span>}
        <div className="kmbars">
          {weeks.map((w) => (
            <div key={w.start}>
              <span className="l">{w.km == null ? "—" : w.km >= 10 ? Math.round(w.km) : w.km}</span>
              {w.km != null && <div className="b" style={{ height: Math.max(2, Math.round((w.km / max) * H)) }} />}
            </div>
          ))}
          {km.planned != null && (
            <div><span className="l plan">{km.planned}</span><div className="b plan" style={{ height: Math.round((km.planned / max) * H) }} /></div>
          )}
        </div>
        <div className="kmcap"><span>{shortDate(weeks[0].start)}</span><span className="plan">This week · plan</span></div>
      </section>

      <section className="psec" aria-label="Key lifts">
        <h2 className="bar-t">KEY LIFTS · BEST WORKING SET</h2>
        {lifts.map((l) => (
          <button key={l.cat} className="liftrow" disabled={!l.id} aria-label={`${l.cat}: ${l.name}, ${l.best}`} onClick={() => l.id && onLift(l.id)}>
            <span className="tx"><span className="nm">{l.name}</span><span className="wh">{l.when}</span></span>
            <span className="bs">{l.best}</span>
            <span className={`dl ${l.up ? "up" : ""}`}>{l.delta}</span>
          </button>
        ))}
        <span className="foot">Latest squat, press, deadlift and row. Change vs the session before. Tap a lift for its full history.</span>
      </section>

      <section className="psec" aria-label="Sets per muscle group">
        <h2 className="bar-t">WORKING SETS · THIS WEEK VS LAST</h2>
        {muscles.map((m) => (
          <div key={m.group} className="liftrow" role="group" aria-label={`${groupLabel(m.group)}: ${m.now} this week, ${m.prev} last week`}>
            <span className="tx"><span className="nm">{groupLabel(m.group)}</span><span className="wh">Last week {m.prev}</span></span>
            <span className="bs">{m.now}</span>
            <span className={`dl ${m.now > m.prev ? "up" : ""}`}>{m.now === m.prev ? "=" : `${m.now > m.prev ? "+" : "−"}${Math.abs(m.now - m.prev)}`}</span>
          </div>
        ))}
        {!muscles.length && <span className="lead">{bank.length ? "No lifting sets logged this week or last." : "Exercise list not loaded yet: open the app online once."}</span>}
        <span className="foot">Counted by each exercise's main muscle. Warm-up sets are not counted.</span>
      </section>

      <section className="psec" aria-label="HYROX stations">
        <h2 className="bar-t">HYROX STATIONS · LAST, BEST, TREND</h2>
        {board.map((r) => (
          <button key={r.key} className="liftrow" aria-label={`${r.name} ${r.variant}: last ${fmtS(r.last)}, best ${fmtS(r.best)}`} onClick={() => onStation(r)}>
            <span className="tx"><span className="nm">{r.name}{r.variant ? ` · ${r.variant}` : ""}</span>
              <span className="wh">Best {fmtS(r.best)}{r.gap != null ? ` · target ${fmtS(r.target!)} (${signedTime(r.gap)})` : ""}</span></span>
            <span className={`bs tone-${trendTone(r.trend)}`}>{fmtS(r.last)}</span>
            <span className={`dl tone-${trendTone(r.trend)}`}>{signedTime(r.trend)}</span>
          </button>
        ))}
        {!board.length && (
          <div className="empty-box">
            <span className="a">No station times yet</span>
            <span className="b">Times appear here once you log a HYROX session, on the phone or the watch: last, best, and the trend over your last 6.</span>
          </div>
        )}
        {board.length > 0 && <span className="foot">Same distance, reps and load only. Green = faster than your previous results, red = slower, white = no change. Tap a station for its history.</span>}
      </section>
    </div>
  );
}
