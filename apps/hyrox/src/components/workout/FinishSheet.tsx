// 06 finish sheet: duration, working sets, exercises done (skipped ones named), RPE, notes, flag, save.
import { fmtS } from "../../lib/dates";
import { PAIN_AREAS, patchLog, setFeel, setPain, workoutSeconds } from "../../lib/logs";
import { rpeBand } from "../../lib/rpe";
import type { SessionLog } from "../../lib/types";
import { finishStats, hyroxProgress } from "../../lib/workout";
import { Sheet2 } from "./parts";

const nowIso = () => new Date().toISOString();

function skippedText(names: string[]): string {
  if (!names.length) return "";
  const list = names.length > 2 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join(" and ");
  return `${list} not done · ${names.length > 1 ? "they stay" : "it stays"} in your log as skipped`;
}

export default function FinishSheet({ open, log, commit, onClose, onSave }: {
  open: boolean; log: SessionLog; commit: (l: SessionLog) => void; onClose: () => void; onSave: () => void;
}) {
  const secs = log.status === "done" ? (log.payload.duration_seconds ?? workoutSeconds(log)) : workoutSeconds(log);
  let stats: { v: string; k: string }[];
  let sub: string;
  if (log.kind === "hyrox") {
    const items = log.payload.items ?? [];
    const p = hyroxProgress(log);
    const rounds = new Set(items.map((x) => x.round));
    const roundsDone = [...rounds].filter((r) => items.filter((x) => x.round === r).every((x) => x.done)).length;
    stats = [{ v: `${p.done} / ${p.total}`, k: "Stations" }, { v: `${roundsDone} / ${rounds.size}`, k: "Rounds" }];
    const left = p.total - p.done;
    sub = left ? `${left} station${left > 1 ? "s" : ""} not done · ${left > 1 ? "they stay" : "it stays"} in your log as skipped` : "";
  } else {
    const f = finishStats(log);
    stats = [{ v: String(f.sets), k: "Working sets" }, { v: `${f.done} / ${f.total}`, k: "Exercises" }];
    sub = skippedText(f.skipped);
  }
  const set = (p: Parameters<typeof patchLog>[1]) => commit(patchLog(log, p, nowIso()));

  return (
    <Sheet2 open={open} onClose={onClose} label="Finish session">
      <div className="sh-head">
        <h2 className="sh-title">Finish {log.title}</h2>
        {sub && <span className="sh-sub">{sub}</span>}
      </div>
      <div className="fin-stats">
        <div><span className="v">{secs == null ? "—" : fmtS(secs)}</span><span className="k">Duration</span></div>
        {stats.map((s) => <div key={s.k}><span className="v">{s.v}</span><span className="k">{s.k}</span></div>)}
      </div>
      <div className="field">
        <div className="rpe-head"><span className="lbl15">HOW HARD? (RPE)</span><span className="hint">{rpeBand(log.rpe)?.word ?? "1 easy · 10 max"}</span></div>
        <div className="rpe2">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button key={n} data-band={rpeBand(n)!.band} aria-pressed={log.rpe === n} aria-label={`RPE ${n}, ${rpeBand(n)!.word}`} onClick={() => set({ rpe: n })}>{n}</button>
          ))}
        </div>
        <div className="rpe-words" aria-hidden="true"><span>Easy</span><span>Moderate</span><span>Hard</span><span>All out</span></div>
      </div>
      <div className="field">
        <span className="lbl15">HOW DID IT FEEL?</span>
        <div className="filters feel" role="group" aria-label="How did it feel">
          {([["easy", "Too easy"], ["right", "Just right"], ["hard", "Too hard"]] as const).map(([k, label]) => (
            <button key={k} aria-pressed={log.payload.feel === k} onClick={() => commit(setFeel(log, log.payload.feel === k ? undefined : k, nowIso()))}>{label}</button>
          ))}
        </div>
      </div>
      <button className="switch-row" aria-pressed={log.payload.pain !== undefined}
        onClick={() => commit(setPain(log, log.payload.pain === undefined ? [] : null, nowIso()))}>
        <span className="trk"><span className="knob" /></span>
        <span style={{ flex: 1 }}>Pain or discomfort?</span>
      </button>
      {log.payload.pain !== undefined && (
        <div className="filters feel" role="group" aria-label="Where">
          {PAIN_AREAS.map((a) => {
            const on = log.payload.pain!.includes(a);
            return <button key={a} aria-pressed={on}
              onClick={() => commit(setPain(log, on ? log.payload.pain!.filter((x) => x !== a) : [...log.payload.pain!, a], nowIso()))}>{a[0].toUpperCase() + a.slice(1)}</button>;
          })}
        </div>
      )}
      <label className="field">
        <span className="lbl15">NOTES FOR THE COACH</span>
        <textarea className="ta" placeholder="Where it hurt, swaps, how it felt" value={log.notes}
          onChange={(e) => set({ notes: e.target.value })} />
      </label>
      <button className="switch-row" aria-pressed={log.flag_for_coach} onClick={() => set({ flag_for_coach: !log.flag_for_coach })}>
        <span className="trk"><span className="knob" /></span>
        <span style={{ flex: 1 }}>Flag for the Sunday coach run{log.payload.auto_flag && log.flag_for_coach ? " · set for you" : ""}</span>
      </button>
      <div className="sh-btns">
        <button className="btn-2" onClick={onClose}>KEEP GOING</button>
        <button className="btn-1" onClick={onSave}>SAVE SESSION</button>
      </div>
    </Sheet2>
  );
}
