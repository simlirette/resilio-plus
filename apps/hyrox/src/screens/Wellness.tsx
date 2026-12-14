// Wellness tab (docs/design/hyrox-ui/wellness/wellness-handoff/screens/01 + 04). Read-only.
import { normalOf, type DayRow } from "../../supabase/functions/_shared/wellness";
import { Icon } from "../components/Icon";
import { Gauge, Ring, Spark } from "../components/WellnessGraphics";
import { addDays, dayLabel } from "../lib/dates";
import type { WellnessData } from "../lib/wellnessdata";
import {
  RECHARGE_LABEL, byDay, dayShortUpper, deltaText, flat, fmtDur, lastUpdate, nightLabel, normalFooter,
  pageState, rejectionLines, ringFraction, signed, sourceLabel, sparkPoints, tileRejection, timeLabel, val, vo2Footer, weekdayLetter,
  type SourceHealth,
} from "../lib/wellnessview";

const SOURCE_NAME = { polar: "Polar Loop · AccessLink", intervals: "Garmin FR55 · via Intervals.icu" } as const;
const PROVIDER = { polar: "Polar", intervals: "Intervals.icu" } as const;
const TILES: { field: string; label: string; unit: string; dp: number }[] = [
  { field: "avgSleepingHR", label: "Sleeping HR", unit: "bpm", dp: 0 },
  { field: "restingHR", label: "Resting HR", unit: "bpm", dp: 0 },
  { field: "breathingRate", label: "Breathing", unit: "/min", dp: 1 },
  { field: "vo2max", label: "VO2max", unit: "ml/kg/min", dp: 0 },
];

function Header({ today, upd }: { today: string; upd: string | null }) {
  return (
    <div className="w-head">
      <div><h1 className="scr-title">WELLNESS</h1><div className="w-sub">{dayLabel(today)} · last night and today</div></div>
      {upd && <span className="w-upd">Updated {upd}</span>}
    </div>
  );
}

function FailCard({ f, today, states }: { f: SourceHealth; today: string; states: WellnessData["states"] }) {
  const who = PROVIDER[f.source];
  const since = timeLabel(f.lastSuccess, today);
  const body = f.reconnect
    ? `${who}'s last update was ${since}. Reconnect ${who} on the PC.`
    : `${who} hasn't answered since ${since}. The app tries again at each sync.`;
  const fallback = f.source === "polar" ? " Until then sleep and HRV come from Intervals.icu, which also receives your Loop data." : "";
  return (
    <section className="w-card w-alert" aria-label={`${who} stopped answering`}>
      <h2><Icon name="info" size={20} />{who} stopped answering</h2>
      <p className="w-mute" style={{ fontSize: 14 }}>{body}{fallback}</p>
      <div className="w-src" style={{ paddingTop: 10 }}>
        {states.map((s) => <div className="w-row" key={s.source}><span>{SOURCE_NAME[s.source]}</span><span>{timeLabel(s.last_success_at, today)}</span></div>)}
      </div>
    </section>
  );
}

function Tile({ t, idx, day, fallback, all }: { t: (typeof TILES)[number]; idx: Map<string, DayRow>; day: string; fallback: string | null; all: ReturnType<typeof flat> }) {
  let on = day;
  let v = val(idx, day, t.field);
  if (v === null && fallback && val(idx, fallback, t.field) !== null) { on = fallback; v = val(idx, fallback, t.field); }
  const rej = v === null ? tileRejection(t.field, idx.get(day)) : null;
  const src = sourceLabel(t.field, idx.get(on)?.src[t.field]);
  const foot = rej ?? (t.field === "vo2max" ? vo2Footer(idx, on) : normalFooter(normalOf(all, t.field, on), t.dp));
  const text = v === null ? "—" : v.toFixed(t.dp);
  return (
    <section className="w-card w-tile" aria-label={`${t.label} ${v === null ? "no value" : `${text} ${t.unit}`}`}>
      <div className="w-row"><span className="w-lbl">{t.label}</span>{src && <span className="w-tag">{src}</span>}</div>
      {on !== day && <span className="on-day">{dayShortUpper(on)}</span>}
      <div><span className={`w-num${v === null ? " none" : ""}`}>{text}</span>{v !== null && <span className="u">{t.unit}</span>}</div>
      <Spark points={sparkPoints(idx, t.field, on)} />
      <span className="foot">{foot}</span>
    </section>
  );
}

export default function Wellness({ w, today, day, setDay, onHrv }: {
  w: WellnessData | null; today: string; day: string; setDay: (d: string) => void; onHrv: () => void;
}) {
  const ps = w ? pageState(w.days, w.states, today, new Date()) : null;
  const upd = w ? lastUpdate(w.states) : null;
  if (!w || !ps || ps.nothingSynced)
    return <div className="scr"><Header today={today} upd={null} /><div className="w-card">No wellness data yet. It arrives after the first Polar sync.</div></div>;

  const idx = byDay(w.days), all = flat(w.days), row = idx.get(day);
  const n = normalOf(all, "hrv", day);
  const hrv = val(idx, day, "hrv");
  const missingLastNight = day === today && ps.lastNightMissing;
  const fallback = missingLastNight ? addDays(today, -1) : null;
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const sleep = val(idx, day, "sleepSecs");
  const stages = (["deepSecs", "remSecs", "lightSecs", "interruptionSecs"] as const).map((f) => val(idx, day, f));
  const stageTotal = stages.reduce<number>((a, b) => a + (b ?? 0), 0);
  const sleepN = normalOf(all, "sleepSecs", day);
  const score = val(idx, day, "sleepScore"), rech = val(idx, day, "rechargeStatus"), ans = val(idx, day, "ansCharge");
  const yest = addDays(day, -1);
  const rejected = rejectionLines(row);

  return (
    <div className="scr">
      <Header today={today} upd={upd ? timeLabel(upd, today) : null} />
      {ps.failing.map((f) => <FailCard key={f.source} f={f} today={today} states={w.states} />)}

      <div className="w-week" role="group" aria-label="Day">
        {week.map((d) => {
          const v = val(idx, d, "hrv"), dn = normalOf(all, "hrv", d);
          return (
            <button key={d} className="w-day" aria-pressed={d === day} onClick={() => setDay(d)}
              aria-label={`${dayLabel(d)}, ${v === null ? "no data" : `HRV ${v}`}`}>
              {weekdayLetter(d)}
              <Ring frac={ringFraction(v, dn.state === "ready" ? dn.median : null)} selected={d === day} empty={v === null} />
              <span className="n">{Number(d.slice(8))}</span>
            </button>
          );
        })}
      </div>

      {missingLastNight ? (
        <section className="w-card w-hero" aria-label="Last night not in yet">
          <div className="w-row"><span className="w-tt">Last night</span><span className="w-mute">{nightLabel(day)}</span></div>
          <div style={{ margin: "0 auto" }}><Gauge size={120} r={50} stroke={10} frac={null} dashed /></div>
          <span className="w-delta">Your Loop hasn't synced last night yet</span>
          <span className="w-mute">Open Polar Flow so the Loop syncs, then come back here. Yesterday's values stay below.</span>
        </section>
      ) : n.state === "building" ? (
        <button className="w-card w-hero" onClick={onHrv} aria-label={`HRV ${hrv ?? "no value"}. Normal after 7 nights. Open HRV details`}>
          <div className="w-row"><span className="w-tt">Last night</span><span className="w-mute">{nightLabel(day)}</span></div>
          <div className="w-row" style={{ alignItems: "center" }}>
            <div><span className={`w-num${hrv === null ? " none" : ""}`} style={{ fontSize: 48 }}>{hrv ?? "—"}</span> <span className="w-mute">ms HRV</span></div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8, textAlign: "left", paddingLeft: 16, borderLeft: "1px solid var(--line)" }}>
              <span style={{ fontSize: 15 }}>Your normal shows after 7 nights.</span>
              <div className="w-build" aria-hidden="true">{Array.from({ length: 7 }, (_, i) => <span key={i} className={i < n.nights ? "on" : ""} />)}</div>
              <span className="w-mute">{n.nights} of 7 nights</span>
            </div>
          </div>
        </button>
      ) : (
        <button className="w-card w-hero" onClick={onHrv}
          aria-label={`Last night HRV ${hrv ?? "no value"} ms, normal ${Math.round(n.median)} ms. Open HRV details`}>
          <div className="w-row"><span className="w-tt">Last night</span><span className="w-mute">{nightLabel(day)}</span></div>
          <div className="w-gauge-wrap">
            <Gauge size={210} r={78} stroke={14} frac={ringFraction(hrv, n.median)} tick />
            <div className="w-gauge-c"><span className={`w-num${hrv === null ? " none" : ""}`}>{hrv ?? "—"}</span><span className="u">MS · HRV</span></div>
          </div>
          {n.delta !== null && <span className="w-delta">{deltaText(n.delta, "ms")}</span>}
          <span className="w-mute">Normal {Math.round(n.median)} ms · median of {n.nights} nights in the last 28</span>
        </button>
      )}

      <div className="w-tiles">{TILES.map((t) => <Tile key={t.field} t={t} idx={idx} day={day} fallback={fallback} all={all} />)}</div>

      {sleep !== null && (
        <section className="w-card" aria-label={`Sleep ${fmtDur(sleep)}`}>
          <div className="w-row"><span className="w-tt">Sleep</span>{sourceLabel("sleepSecs", row?.src.sleepSecs) && <span className="w-tag">{sourceLabel("sleepSecs", row?.src.sleepSecs)}</span>}</div>
          <div className="w-row"><span className="w-num" style={{ fontSize: 40 }}>{fmtDur(sleep)}</span>
            {sleepN.state === "ready" && <span className="w-mute">Normal {fmtDur(sleepN.median)}</span>}</div>
          {stageTotal > 0 && (<>
            <div className="w-sleep-bar" aria-hidden="true">
              {stages.map((s, i) => s ? <span key={i} style={{ flex: s, background: ["var(--text)", "var(--stage-rem)", "var(--text-4)", "var(--line-strong)"][i] }} /> : null)}
            </div>
            <div className="w-legend">
              {["Deep", "REM", "Light", "Woken"].map((k, i) => (
                <div key={k}><i style={{ background: ["var(--text)", "var(--stage-rem)", "var(--text-4)", "var(--line-strong)"][i] }} />{k}<b>{fmtDur(stages[i])}</b></div>
              ))}
            </div>
          </>)}
        </section>
      )}

      {(score !== null || rech !== null || ans !== null) && (
        <section className="w-card out" aria-label="Polar's scores">
          <div><div className="w-tt">Polar's scores</div><div className="w-mute">Polar's own calculation, not a measurement.</div></div>
          <div>
            {score !== null && <div className="w-score"><span>Sleep score</span><span><span className="w-num">{score}</span><small>/ 100</small></span></div>}
            {rech !== null && <div className="w-score"><span>Nightly Recharge</span><span><span className="w-num">{RECHARGE_LABEL[rech] ?? rech}</span><small>· {rech} of 6</small></span></div>}
            {ans !== null && <div className="w-score"><span>ANS charge</span><span><span className="w-num">{signed(ans, 1)}</span><small>on −10…+10</small></span></div>}
          </div>
        </section>
      )}

      <section className="w-card" aria-label="Activity">
        <div className="w-row"><span className="w-tt">Activity</span>{sourceLabel("steps", row?.src.steps) && <span className="w-tag">{sourceLabel("steps", row?.src.steps)}</span>}</div>
        <div className="w-act">
          {[[val(idx, day, "steps"), day === today ? "Steps so far" : "Steps"], [val(idx, yest, "steps"), "Steps yesterday"], [val(idx, yest, "activeKcal"), "Active kcal yest."]].map(([v, k]) => (
            <div key={k as string}><span className={`w-num${v === null ? " none" : ""}`}>{v === null ? "—" : Math.round(v as number).toLocaleString("en-US")}</span><span className="w-mute" style={{ fontSize: 12 }}>{k}</span></div>
          ))}
        </div>
      </section>

      <section className="w-src" aria-label="Sources">
        <span className="w-lbl">Sources</span>
        {w.states.map((s) => <div className="w-row" key={s.source}><span>{SOURCE_NAME[s.source]}</span><span>synced {timeLabel(s.last_success_at, today)}</span></div>)}
        {rejected.length ? rejected.map((l) => <span key={l} className="w-mute">{l}</span>)
          : <span className="w-mute">No values ignored {day === today ? "last night" : `on ${dayLabel(day)}`}. Each value shows the device it came from.</span>}
      </section>
    </div>
  );
}
