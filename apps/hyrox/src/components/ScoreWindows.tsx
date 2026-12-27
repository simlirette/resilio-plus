// The three score windows (scores handoff screens 02, 03 and 04).
import {
  areaLabel, fmtHm, hrvWord, hrWord, musclesLabel, recoveryHeadline, recoverySentence, sleepCaption, sleepHeadline, sleepSentence,
} from "../../supabase/functions/_shared/scores";
import { addDays, shortDate } from "../lib/dates";
import { recoveryChart, sleepBars, stageBar, type TodayScores } from "../lib/todayscores";
import WindowSheet from "./WindowSheet";

const W = 350, H = 116, TREND_H = 80;
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dow = (day: string) => { const [y, m, d] = day.split("-").map(Number); return DOW[new Date(y, m - 1, d).getDay()]; };
const r0 = (n: number) => Math.round(n);

function Big({ score, headline }: { score: number | null; headline: string | null }) {
  return (
    <div className="scw-big">
      <span className="n">{score ?? "—"}<small> / 100</small></span>
      {headline && <span className="h">{headline}</span>}
    </div>
  );
}

function Part({ name, word, hint, value }: { name: string; word: string; hint: string; value: string }) {
  return (
    <div className="scw-part">
      <div className="a"><span>{name}</span><span>{word}</span></div>
      <div className="b"><span>{hint}</span><span className="v">{value}</span></div>
    </div>
  );
}

export function RecoveryWindow({ t, today, onClose }: { t: TodayScores; today: string; onClose: () => void }) {
  const r = t.recovery;
  const c = recoveryChart(t.series, t.range, W, H);
  const first = t.series.length ? shortDate(addDays(today, 1 - t.series.length)) : "";
  const gapDays = t.series.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0).length;
  const text = r.state === "ready" ? recoverySentence(r.score) : r.state === "building" ? r.text : "No reading from last night yet.";
  return (
    <WindowSheet title="Recovery" onClose={onClose}>
      {t.polar && <p className="scw-polar" role="status">{t.polar}</p>}
      <div className="scw-top">
        <Big score={r.score} headline={r.state === "ready" ? recoveryHeadline(r.score) : null} />
        <span className="scw-text">{text}</span>
      </div>
      <div className="scw-chart">
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img"
          aria-label={`Recovery over the last ${t.series.length} days${gapDays ? `, ${gapDays} without a score` : ""}`}>
          {c.band && <rect x="0" y={c.band.y} width={W} height={c.band.h} rx="4" fill="var(--line)" />}
          {c.path && <path d={c.path} fill="none" stroke="var(--text-3)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
          {c.gaps.map((g) => <circle key={g.i} cx={g.x} cy={g.y} r="4" fill="none" stroke="var(--text-3)" strokeWidth="1.5" strokeDasharray="2 2" />)}
          {c.today && <circle cx={c.today.x} cy={c.today.y} r="6" fill="var(--text)" />}
        </svg>
        <div className="scw-axis"><span>{first}</span>{c.band && <span>Grey band: your usual range</span>}<span>Today</span></div>
      </div>
      {r.state === "ready" && (
        <div className="scw-parts">
          <h2 className="scw-h2">WHAT MAKES THIS SCORE</h2>
          <Part name="Heart rhythm (HRV)" word={hrvWord(r.hrv.pct)} hint="Higher usually means more rested"
            value={`${r0(r.hrv.value)} ms · normal ${r0(r.hrv.normal)}`} />
          <Part name="Sleeping heart rate" word={hrWord(r.hr.delta)} hint="Lower usually means more rested"
            value={`${r0(r.hr.value)} bpm · normal ${r0(r.hr.normal)}`} />
          <div className="scw-part mus">
            <div className="a"><span>Muscles</span><span>{musclesLabel(r.muscles.part)}</span></div>
            <div className="b"><span>Estimated from your recent lifting and runs</span></div>
            <div className="scw-areas">
              {([["Legs", r.muscles.legs], ["Push", r.muscles.push], ["Pull", r.muscles.pull]] as const).map(([k, v]) => (
                <div key={k}><span>{k}</span><b>{areaLabel(v)}</b></div>
              ))}
            </div>
            {r.muscles.notCounted.length > 0 && (
              <span className="scw-note">{r.muscles.notCounted.length} exercise{r.muscles.notCounted.length === 1 ? "" : "s"} not counted</span>
            )}
          </div>
        </div>
      )}
    </WindowSheet>
  );
}

export function SleepWindow({ t, onClose }: { t: TodayScores; onClose: () => void }) {
  const s = t.sleep;
  const normal = s.normal.state === "ready" ? s.normal.median : null;
  const b = sleepBars(t.nights, normal, 98);
  const stages = stageBar(s.vals);
  const total = stages.reduce((a, x) => a + x.secs, 0);
  const missing = t.nights.filter((n) => n.secs === null).length;
  return (
    <WindowSheet title="Sleep" onClose={onClose}>
      {t.polar && <p className="scw-polar" role="status">{t.polar}</p>}
      <div className="scw-top">
        <Big score={s.score} headline={s.score === null ? null : sleepHeadline(s.score)} />
        <span className="scw-text">{sleepSentence(s.secs, s.normal)}</span>
      </div>
      <div className="scw-bars-wrap">
        <div className="scw-bars" role="img" aria-label={`Hours slept over the last ${t.nights.length} nights${missing ? `, ${missing} with no data` : ""}`}>
          {b.bars.map((x, i) => (x.h === null
            ? <div key={x.day} className="bar none" />
            : <div key={x.day} className={`bar${i === b.bars.length - 1 ? " now" : ""}`} style={{ height: Math.max(4, x.h) }} />))}
          {b.normal !== null && <div className="norm" style={{ bottom: b.normal }} />}
        </div>
        <div className="scw-days">{t.nights.map((n, i) => <span key={n.day} className={i === t.nights.length - 1 ? "now" : ""}>{dow(n.day)}</span>)}</div>
        {sleepCaption(t.nights, s.normal) && <span className="scw-note">{sleepCaption(t.nights, s.normal)}</span>}
      </div>
      {stages.length > 0 && (
        <div className="scw-stages">
          <h2 className="scw-h2">LAST NIGHT</h2>
          <div className="scw-stagebar" aria-hidden="true">{stages.map((x) => <span key={x.key} className={`st-${x.key}`} style={{ flex: total ? x.secs / total : 1 }} />)}</div>
          {stages.map((x) => (
            <div key={x.key} className="scw-stage">
              <i className={`st-${x.key}`} />
              <span>{x.name}{x.meaning && <small> · {x.meaning}</small>}</span>
              <b>{fmtHm(x.secs)}</b>
            </div>
          ))}
        </div>
      )}
      <span className="scw-foot">Polar calculates this score from how long and how well you slept.</span>
    </WindowSheet>
  );
}

const changeText = (n: number) => (n === 0 ? "No change in 4 weeks" : `${n > 0 ? "+" : "−"}${Math.abs(n)} in 4 weeks`);

function Bar({ name, weight, value, hint, children }: { name: string; weight: number; value: number | null; hint: string; children?: React.ReactNode }) {
  return (
    <div className="scw-fpart">
      <div className="a"><span>{name} <small>counts for {weight}%</small></span><b>{value === null ? "—" : r0(value)}</b></div>
      <div className="scw-bar" aria-hidden="true">{value !== null && <i style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />}</div>
      <span className="h">{hint}</span>
      {children}
    </div>
  );
}

function Now({ label, hint, value, unit }: { label: string; hint: string; value: string; unit?: string }) {
  return (
    <div className="scw-now">
      <span className="a">{label}<small>{hint}</small></span>
      <b>{value}{unit && value !== "—" && <small> {unit}</small>}</b>
    </div>
  );
}

export function FitnessWindow({ t, onClose }: { t: TodayScores; onClose: () => void }) {
  const f = t.fit;
  const c = recoveryChart(f.trend.map((p) => p.score), null, W, TREND_H, true);
  const weeks = f.trend.length - 1;
  const { race, vo2, maxHr } = f.now;
  return (
    <WindowSheet title="Fitness" onClose={onClose}>
      <div className="scw-top">
        <Big score={f.score} headline={f.change === null ? null : changeText(f.change)} />
        {f.score !== null && f.sentence && <span className="scw-text">{f.sentence}</span>}
        {f.missing.map((m) => <span key={m} className="scw-text">{m}</span>)}
      </div>
      {f.trendNote ? (
        f.trend.length > 0 && <span className="scw-note">{f.trendNote}</span>
      ) : (
        <div className="scw-chart">
          <svg width="100%" viewBox={`0 0 ${W} ${TREND_H}`} role="img" aria-label={`Fitness each week over the last ${weeks} weeks`}>
            {c.path && <path d={c.path} fill="none" stroke="var(--text-3)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
            {c.gaps.map((g) => <circle key={g.i} cx={g.x} cy={g.y} r="4" fill="none" stroke="var(--text-3)" strokeWidth="1.5" strokeDasharray="2 2" />)}
            {c.today && <circle cx={c.today.x} cy={c.today.y} r="6" fill="var(--text)" />}
          </svg>
          <div className="scw-axis"><span>{weeks} weeks ago</span><span>Today</span></div>
        </div>
      )}
      <div className="scw-parts">
        <h2 className="scw-h2">WHAT MAKES THIS SCORE</h2>
        <Bar name="Endurance" weight={65} value={f.endurance} hint="Your VO2max compared with men your age" />
        <Bar name="Strength" weight={35} value={f.strength} hint="Your best recent lifts for your body weight">
          <div className="scw-areas">
            {([["Leg", f.areas.leg], ["Press", f.areas.press], ["Pull", f.areas.pull]] as const).map(([k, a]) => (
              <div key={k}><span>{k}</span><b>{a ? r0(a.score) : "—"}</b>{a?.old && <small>old</small>}</div>
            ))}
          </div>
        </Bar>
      </div>
      <div className="scw-nows">
        <h2 className="scw-h2">WHERE YOU ARE NOW</h2>
        <Now label={race?.label ?? "10 km time"} hint="Estimate if you raced today" value={race?.time ?? "—"} />
        <Now label="VO2max" value={vo2 ? String(vo2.value) : "—"}
          hint={vo2 ? `${vo2.estimated ? "Estimated from your runs" : "How much oxygen you can use"} · ${shortDate(vo2.day)}` : "How much oxygen you can use"} />
        <Now label="Max heart rate" value={maxHr ? String(maxHr.bpm) : "—"} unit="bpm"
          hint={maxHr ? `Highest in a hard session · ${shortDate(maxHr.day)}` : "Highest in a hard session"} />
      </div>
    </WindowSheet>
  );
}
