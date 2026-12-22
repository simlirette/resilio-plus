// CANCEL · LOG · MOVE for a planned session that isn't done (Today card 02, session details 03).
// Built for any kind; shown on runs only for now. The sheets save through the app state like any edit.
import { useEffect, useState } from "react";
import { markMissed, stravaLog } from "../lib/logs";
import { moveDays, moveOverride, moveWarning } from "../lib/overrides";
import { StravaError, stravaRun, stravaRuns, type RunSummary } from "../lib/strava";
import { stravaRow, takenBy } from "../lib/stravaview";
import type { SessionLog, SessionRef } from "../lib/types";
import { useApp } from "../state/AppState";
import { KindIcon } from "./Icon";
import { Sheet2 } from "./workout/parts";

const nowIso = () => new Date().toISOString();
export const noun = (s: SessionRef) => (s.kind === "run" ? "run" : "session");

export interface PlannedActionHandlers { onCancel: (s: SessionRef) => void; onLog: (s: SessionRef) => void; onMove: (s: SessionRef) => void }

/** The three buttons, left to right: CANCEL (outlined) · LOG (yellow) · MOVE (outlined). */
export function ActionBar({ s, onCancel, onLog, onMove }: { s: SessionRef } & PlannedActionHandlers) {
  return (
    <div className="act3" role="group" aria-label={`${s.title}: actions`}>
      <button className="act-2" onClick={() => onCancel(s)}>CANCEL</button>
      <button className="act-1" onClick={() => onLog(s)}>LOG</button>
      <button className="act-2" onClick={() => onMove(s)}>MOVE</button>
    </div>
  );
}

/** "Cancel this run?": missed + a note for the coach, flagged for Sunday. Undo = discard the log. */
export function CancelSheet({ s, onClose }: { s: SessionRef | null; onClose: () => void }) {
  const { logs, save } = useApp();
  const [note, setNote] = useState("");
  useEffect(() => setNote(""), [s?.id]);
  if (!s) return null;
  const cur = logs[s.logId] && !logs[s.logId].deleted ? logs[s.logId] : null;
  return (
    <Sheet2 open onClose={onClose} label={`Cancel this ${noun(s)}?`}>
      <div className="sh-head"><h2 className="sh-title">Cancel this {noun(s)}?</h2>
        <span className="sh-sub">It shows as missed. The coach reads your note on Sunday.</span></div>
      <label className="field">
        <span className="lbl15">NOTE FOR THE COACH</span>
        <textarea className="ta" aria-label="Note for the coach" placeholder="e.g. too cold, -8 °C" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="sh-btns">
        <button className="btn-2" onClick={onClose}>KEEP</button>
        <button className="btn-1" onClick={() => { save(markMissed(s, cur, note.trim(), nowIso())); onClose(); }}>CANCEL {noun(s).toUpperCase()}</button>
      </div>
    </Sheet2>
  );
}

type StravaState =
  | { k: "loading" } | { k: "list"; runs: RunSummary[] } | { k: "error"; message: string } | { k: "attaching"; id: string };

/** LOG: the athlete's Strava runs of the last 3 days; tap one to attach it. Manual entry as fallback. */
export function StravaSheet({ s, onClose, onLogged, onManual }: {
  s: SessionRef | null; onClose: () => void; onLogged: (l: SessionLog) => void; onManual: (s: SessionRef) => void;
}) {
  const { logs, save } = useApp();
  const [st, setSt] = useState<StravaState>({ k: "loading" });
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const load = () => {
    setSt({ k: "loading" });
    stravaRuns(3).then((r) => { setRuns(r); setSt({ k: "list", runs: r }); })
      .catch((e: unknown) => setSt({ k: "error", message: e instanceof StravaError ? e.message : "Couldn't reach Strava." }));
  };
  useEffect(() => { if (s) load(); }, [s?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return null;
  const cur = logs[s.logId] && !logs[s.logId].deleted ? logs[s.logId] : null;
  const attach = async (r: RunSummary) => {
    setSt({ k: "attaching", id: r.id });
    try {
      const run = await stravaRun(r.id, s.logId);
      const l = stravaLog(s, run, cur, nowIso());
      save(l);
      onLogged(l);
    } catch (e) {
      setSt({ k: "error", message: e instanceof StravaError ? e.message : "Couldn't reach Strava." });
    }
  };
  const manual = <button className="btn-2" onClick={() => onManual(s)}>ENTER MANUALLY</button>;
  return (
    <Sheet2 open onClose={onClose} label="Log from Strava">
      <div className="sh-head"><h2 className="sh-title">Log from Strava</h2>
        <span className="sh-sub">Your runs from the last 3 days. Tap the one you did{s.planned ? ` for ${s.title}` : ""}.</span></div>
      {st.k === "loading" && <p className="sh-state" role="status">Looking for your runs on Strava…</p>}
      {st.k === "attaching" && <p className="sh-state" role="status">Attaching the run…</p>}
      {st.k === "error" && (
        <>
          <p className="sh-state err" role="alert">{st.message}</p>
          <div className="sh-btns"><button className="btn-2" onClick={load}>TRY AGAIN</button>{manual}</div>
        </>
      )}
      {st.k === "list" && !runs.length && (
        <>
          <div className="sh-empty"><b>No run found on Strava</b><span>Nothing in the last 3 days. Enter the distance and time yourself.</span></div>
          <div className="sh-btns">{manual}</div>
        </>
      )}
      {st.k === "list" && runs.length > 0 && (
        <>
          <div className="srun-list">
            {runs.map((r) => {
              const row = stravaRow(r);
              const taken = takenBy(r, logs, s.logId);
              return (
                <button key={r.id} className="srun" disabled={!!taken} aria-label={`${row.when}, ${row.stats}${taken ? ", already attached" : ""}`}
                  onClick={() => void attach(r)}>
                  <span className="w">{row.when}</span>
                  <span className="sts">{row.stats}</span>
                  {taken && <span className="tk">Already attached</span>}
                </button>
              );
            })}
          </div>
          <button className="quiet-link" onClick={() => onManual(s)}>Not there? Enter manually</button>
        </>
      )}
    </Sheet2>
  );
}

/** MOVE: the 7 days of the session's week. Past days off; today and the planned day marked. */
export function MoveSheet({ s, today, onClose }: { s: SessionRef | null; today: string; onClose: () => void }) {
  const { plan, logs, saveOverride } = useApp();
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => setPick(null), [s?.id]);
  if (!s || !plan) return null;
  const days = moveDays(plan, logs, s, today);
  const warn = pick ? moveWarning(plan, logs, s, pick) : null;
  return (
    <Sheet2 open onClose={onClose} label={`Move this ${noun(s)}`}>
      <div className="sh-head"><h2 className="sh-title">Move this {noun(s)}</h2>
        <span className="sh-sub">Pick a day this week. The coach sees the move on Sunday.</span></div>
      <div className="move-days" role="radiogroup" aria-label="Day">
        {days.map((d) => (
          <button key={d.date} role="radio" aria-checked={pick === d.date} disabled={d.past || d.current}
            aria-label={`${d.label}${d.today ? ", today" : ""}${d.planned ? ", planned day" : ""}${d.current ? ", it is here now" : ""}`}
            className={`mday ${pick === d.date ? "sel" : ""} ${d.current ? "here" : ""}`} onClick={() => setPick(d.date)}>
            <span className="dl"><span className="dd">{d.label.toUpperCase()}</span>
              <span className="tags">{d.today && <span className="tag">TODAY</span>}{d.planned && <span className="tag pl">PLANNED</span>}</span></span>
            <span className="ds">
              {d.current && <span className="it"><KindIcon kind={s.kind} size={14} color="var(--accent)" /><span>{s.title}</span></span>}
              {d.sessions.map((x, i) => <span key={i} className="it"><KindIcon kind={x.kind} size={14} color="var(--text-3)" /><span>{x.title}</span></span>)}
              {!d.current && !d.sessions.length && <span className="rest">Rest</span>}
            </span>
          </button>
        ))}
      </div>
      {warn && <p className="move-warn" role="note">{warn}</p>}
      <div className="sh-btns">
        <button className="btn-2" onClick={onClose}>KEEP</button>
        <button className="btn-1" disabled={!pick} onClick={() => { if (pick) { saveOverride(moveOverride(s, pick, nowIso())); onClose(); } }}>MOVE HERE</button>
      </div>
    </Sheet2>
  );
}
