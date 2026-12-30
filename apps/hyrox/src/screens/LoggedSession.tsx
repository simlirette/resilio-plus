// 08 a logged lifting (or HYROX) session, and 12 a logged run. Full page over the tabs; EDIT reopens it.
import { fmtS } from "../lib/dates";
import { patchLog, setMark } from "../lib/logs";
import { logDuration, logHeader, loggedExercises, runSplits, runStats, volumeText } from "../lib/logview";
import { findPlanned } from "../lib/plan";
import type { RunWorkout, SessionLog } from "../lib/types";
import { rpeBand } from "../lib/rpe";
import { itemSummary } from "../lib/workout";
import { Icon, KindIcon } from "../components/Icon";
import { Title } from "../components/workout/parts";
import { useApp } from "../state/AppState";

function Top({ from, onBack, right }: { from: string; onBack: () => void; right: React.ReactNode }) {
  return (
    <div className="det-top">
      <button className="det-back" aria-label={`Back to ${from.toLowerCase()}`} onClick={onBack}><Icon name="chevron-left" size={18} />{from}</button>
      {right}
    </div>
  );
}

function Stats({ items }: { items: { v: string; k: string }[] }) {
  return <div className={`det-stats ${items.length === 4 ? "four" : "three"}`}>{items.map((t) => <div key={t.k}><span className="v">{t.v}</span><span className="k">{t.k}</span></div>)}</div>;
}

function Head({ l }: { l: SessionLog }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span className="kind-line"><KindIcon kind={l.kind} size={16} color="var(--text-3)" />{logHeader(l)}</span>
      <h1 className="det-title big">{l.title.toUpperCase()}</h1>
    </div>
  );
}

/** What the watch cannot be asked to change later: the effort, and "App test, don't count" (trying the app or the watch, never a fitness test). Saved at once, like the run's note. */
function WatchFixes({ l }: { l: SessionLog }) {
  const { save } = useApp();
  const test = l.payload.mark === "test";
  const counts = !l.payload.mark && (l.payload.steps ?? []).some((x) => x.k === "rox");
  return (
    <>
      <div className="field">
        <div className="rpe-head"><span className="lbl15">HOW HARD? (RPE)</span><span className="hint">{rpeBand(l.rpe)?.word ?? "1 easy · 10 max"}</span></div>
        <div className="rpe2">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button key={n} data-band={rpeBand(n)!.band} aria-pressed={l.rpe === n} aria-label={`RPE ${n}, ${rpeBand(n)!.word}`}
              onClick={() => save(patchLog(l, { rpe: n }, new Date().toISOString()))}>{n}</button>
          ))}
        </div>
      </div>
      <button className="switch-row" aria-pressed={test} onClick={() => save(setMark(l, test ? null : "test", new Date().toISOString()))}>
        <span className="trk"><span className="knob" /></span>
        <span style={{ flex: 1 }}>{"App test, don't count"}</span>
      </button>
      <span className="empty-note">{test ? "Not counted: no load, no station times."
        : counts ? "Load and station times count." : "The load counts. The station times don't: they include walking."}</span>
    </>
  );
}

export function LoggedSession({ l, from, onBack, onEdit }: { l: SessionLog; from: string; onBack: () => void; onEdit: () => void }) {
  const d = logDuration(l);
  const hyrox = l.kind === "hyrox";
  const items = l.payload.items ?? [];
  const wsteps = l.source === "watch" ? l.payload.steps ?? [] : null;
  const stats = wsteps
    ? [{ v: d ? `${Math.round(d / 60)} min` : "—", k: "Duration" }, { v: String(wsteps.length), k: "Steps" },
      { v: wsteps.some((x) => x.hr) ? String(Math.round(wsteps.filter((x) => x.hr).reduce((a, x) => a + x.hr!, 0) / wsteps.filter((x) => x.hr).length)) : "—", k: "Avg HR" },
      { v: l.rpe ? String(l.rpe) : "—", k: "RPE" }]
    : hyrox
    ? [{ v: d ? `${Math.round(d / 60)} min` : "—", k: "Duration" }, { v: `${items.filter((x) => x.done).length} / ${items.length}`, k: "Stations" },
      { v: String(new Set(items.map((x) => x.round)).size || "—"), k: "Rounds" }, { v: l.rpe ? String(l.rpe) : "—", k: "RPE" }]
    : [{ v: d ? `${Math.round(d / 60)} min` : "—", k: "Duration" },
      { v: String((l.payload.exercises ?? []).reduce((a, e) => a + e.sets.filter((s) => s.done && s.type !== "warmup").length, 0)), k: "Sets" },
      { v: volumeText(l), k: "Volume" }, { v: l.rpe ? String(l.rpe) : "—", k: "RPE" }];
  return (
    <div className="det" role="dialog" aria-label="Logged session">
      <Top from={from} onBack={onBack} right={l.source === "watch" ? <span className="src-tag">From watch</span> : <button className="top-btn" onClick={onEdit}>EDIT</button>} />
      <div className="det-body log">
        <Head l={l} />
        <Stats items={stats} />
        {l.notes.trim() && <div className="notes-box"><span className="k">YOUR NOTES</span><span className="v">{l.notes}</span></div>}
        {wsteps && <WatchFixes l={l} />}
        <div className="did-head"><h2 className="bar-t">WHAT YOU DID</h2><span className="r">{wsteps ? "FROM YOUR WATCH" : "PLANNED"}</span></div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          {wsteps ? wsteps.map((x) => (
            <div key={x.i} className="did">
              <div className="r1"><span className="n">{x.k === "rox" ? "Roxzone" : x.n || x.k}</span><span className="p">{x.dist ? `${x.dist} m` : ""}</span></div>
              <div className="ss"><span>{fmtS(x.s)}</span>{x.rounds != null ? <span>{x.rounds} round{x.rounds === 1 ? "" : "s"}</span> : null}{x.hr ? <span>{Math.round(x.hr)} bpm{x.hrx ? ` · max ${Math.round(x.hrx)}` : ""}</span> : null}</div>
            </div>
          )) : hyrox ? items.map((x, i) => (
            <div key={i}>
              {x.segment_index === 0 && <div className="round-sub">ROUND {x.round}</div>}
              <div className={`did ${x.done ? "" : "skip"}`}>
                <div className="r1"><span className="n">{x.label}</span><span className="p">{x.target_text}</span></div>
                <div className="ss">{x.done ? <><span>{x.duration_seconds ? fmtS(x.duration_seconds) : "—"}</span><span>{itemSummary(x)}</span></> : <span>Skipped</span>}</div>
              </div>
            </div>
          )) : loggedExercises(l).map((e, i) => (
            <div key={i} className={`did ${e.skipped ? "skip" : ""}`}>
              <div className="r1"><span className="n"><Title title={e.name} /></span><span className="p">{e.plan}</span></div>
              {e.replaces && <div className="rep">Replaces {e.replaces}</div>}
              <div className="ss">{e.skipped ? <span>Skipped</span> : e.sets.map((s, j) => <span key={j}>{s}</span>)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function LoggedRun({ l, from, onBack, onEdit }: { l: SessionLog; from: string; onBack: () => void; onEdit: () => void }) {
  const { plan, save } = useApp();
  const s = runStats(l);
  const splits = runSplits(l);
  const planned = plan && l.planned_session_id ? (findPlanned(plan, l.planned_session_id) as RunWorkout | null) : null;
  return (
    <div className="det" role="dialog" aria-label="Logged run">
      <Top from={from} onBack={onBack} right={l.source === "strava"
        ? <span className="src-tag">From Strava</span> : <button className="top-btn" onClick={onEdit}>EDIT</button>} />
      <div className="det-body log run">
        <Head l={l} />
        <Stats items={[{ v: s.distance, k: "Distance" }, { v: s.time, k: "Time" }, { v: s.pace, k: "Pace /km" }, { v: s.hr, k: "Avg HR" }]} />
        {planned ? (
          <div className="plan-card matched">
            <Icon name="calendar" size={18} color="var(--text-3)" />
            <span>Planned: {planned.distance_km} km{planned.pace_range ? ` at ${planned.pace_range.replace(/-/g, "–")} /km` : ""}
              {planned.hr_range_low && planned.hr_range_high ? `, HR ${planned.hr_range_low}–${planned.hr_range_high}` : ""}.
              {" "}You ran {s.distance}{s.pace !== "—" ? ` at ${s.pace} /km` : ""}.</span>
          </div>
        ) : (
          <div className="plan-card">
            <Icon name="calendar" size={18} color="var(--text-3)" />
            <span>Not in the plan. It counts as an extra run in this week's total.</span>
          </div>
        )}
        <section style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ paddingBottom: 6 }}><h2 className="bar-t">SPLITS</h2></div>
          <div className="splits-h"><span>KM</span><span>PACE</span><span>AVG HR</span><span>MAX HR</span></div>
          {splits.length ? splits.map((x, i) => (
            <div key={i} className="splits-r"><span>{x.km}</span><span>{x.pace}</span><span>{x.avg}</span><span>{x.max}</span></div>
          )) : <span className="empty-note" style={{ padding: "10px 0", borderTop: "1px solid var(--surface-2)" }}>No splits for this run.</span>}
        </section>
        <label className="field">
          <span className="lbl15">NOTE FOR THE COACH</span>
          <textarea className="ta run" placeholder="How it felt, why it was short…" value={l.notes}
            onChange={(e) => save(patchLog(l, { notes: e.target.value }, new Date().toISOString()))} />
        </label>
      </div>
    </div>
  );
}
