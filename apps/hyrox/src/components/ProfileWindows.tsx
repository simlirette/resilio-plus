// Profile windows (scores handoff 06-09): edit Age, Body weight, Training week, Injuries; Polar, Strava and watch status.
// SAVE writes, closes and updates the row; X closes without saving; a failed save keeps what was typed.
import { useState } from "react";
import type { Conn } from "../../supabase/functions/_shared/connections";
import {
  DAYS, DAY_LETTER, DEFAULT_SESSION, INJURY_MAX, PLACE_LABEL, cleanInjury, parseAge, parseKg, polarWindow, stepMinutes,
  stravaWindow, toggleDay, validateWeek, type Day, type Place, type ProfileRow,
} from "../lib/profile";
import type { WatchCode } from "../lib/watchcodes";
import WatchCodes from "./WatchCodes";
import WindowSheet from "./WindowSheet";

const OFFLINE = "Could not save. Are you online?";

/** Runs `save`; on failure keeps the window open with the offline line. */
function useSave(save: () => Promise<void>, onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async () => {
    setBusy(true); setErr("");
    try { await save(); onDone(); } catch { setErr(OFFLINE); }
    setBusy(false);
  };
  return { busy, err, setErr, run };
}

function NumberWindow({ title, initial, unit, inputMode, line, parse, save, onClose }: {
  title: string; initial: string; unit?: string; inputMode: "numeric" | "decimal"; line: string;
  parse: (s: string) => { ok: true; value: number } | { ok: false; error: string };
  save: (v: number) => Promise<void>; onClose: () => void;
}) {
  const [text, setText] = useState(initial);
  const s = useSave(async () => {
    const p = parse(text);
    if (!p.ok) throw new Error(p.error);
    await save(p.value);
  }, onClose);
  const submit = () => {
    const p = parse(text);
    if (!p.ok) { s.setErr(p.error); return; }
    void s.run();
  };
  return (
    <WindowSheet title={title} onClose={onClose} short>
      <form className="pf-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label className="pf-num">
          <input data-autofocus aria-label={title} inputMode={inputMode} value={text} onChange={(e) => setText(e.target.value)}
            enterKeyHint="done" autoComplete="off" />
          {unit && <span className="u">{unit}</span>}
        </label>
        <span className="pf-line">{line}</span>
        {s.err && <span className="pf-err" role="alert">{s.err}</span>}
        <button className="btn-1 pf-save" type="submit" disabled={s.busy}>{s.busy ? "SAVING…" : "SAVE"}</button>
      </form>
    </WindowSheet>
  );
}

export function AgeWindow({ age, save, onClose }: { age: number | null; save: (v: number) => Promise<void>; onClose: () => void }) {
  return <NumberWindow title="Age" initial={age == null ? "" : String(age)} inputMode="numeric" parse={parseAge} save={save} onClose={onClose}
    line="Used to compare your endurance in the Fitness score." />;
}

export function WeightWindow({ kg, save, onClose }: { kg: number | null; save: (v: number) => Promise<void>; onClose: () => void }) {
  return <NumberWindow title="Body weight" initial={kg == null ? "" : String(kg)} unit="kg" inputMode="decimal" parse={parseKg} save={save}
    onClose={onClose} line="Used to compare your lifts in the Fitness score." />;
}

export function WeekWindow({ p, save, onClose }: {
  p: ProfileRow | null; save: (v: { train_days: Day[]; max_session_min: number; training_place: Place | null }) => Promise<void>; onClose: () => void;
}) {
  const [days, setDays] = useState<Day[]>(() => DAYS.filter((d) => p?.train_days?.includes(d)));
  const [min, setMin] = useState(p?.max_session_min ?? DEFAULT_SESSION);
  const [place, setPlace] = useState<Place | null>(p?.training_place ?? null);
  const s = useSave(() => save({ train_days: days, max_session_min: min, training_place: place }), onClose);
  const submit = () => {
    const bad = validateWeek(days);
    if (bad) { s.setErr(bad); return; }
    void s.run();
  };
  return (
    <WindowSheet title="Training week" onClose={onClose}>
      <div className="pf-week">
        <div className="pf-q"><span className="t">Days you can train</span><span className="n">{days.length} day{days.length === 1 ? "" : "s"}</span></div>
        <div className="pf-days" role="group" aria-label="Days you can train">
          {DAYS.map((d) => (
            <button key={d} className="pf-day" aria-pressed={days.includes(d)} aria-label={d.charAt(0).toUpperCase() + d.slice(1)}
              onClick={() => { setDays((x) => toggleDay(x, d)); s.setErr(""); }}>{DAY_LETTER[d]}</button>
          ))}
        </div>
        <div className="pf-q pf-min">
          <div className="l"><span className="t">Longest session</span><span className="s">Warm-up included</span></div>
          <div className="pf-step">
            <button aria-label="Shorter" disabled={min <= 30} onClick={() => setMin((m) => stepMinutes(m, -1))}>−</button>
            <span aria-live="polite">{min} min</span>
            <button aria-label="Longer" disabled={min >= 180} onClick={() => setMin((m) => stepMinutes(m, 1))}>+</button>
          </div>
        </div>
        <div className="pf-place">
          <span className="t">Where you train now</span>
          <span className="s">Normal gym means runs and lifting, no HYROX stations.</span>
          <div className="pf-places" role="group" aria-label="Where you train now">
            {(["gym", "hyrox"] as const).map((k) => (
              <button key={k} aria-pressed={place === k} onClick={() => setPlace(k)}>{PLACE_LABEL[k]}</button>
            ))}
          </div>
        </div>
      </div>
      <div className="pf-foot">
        <span className="pf-line">This counts from your next planned week. Your current week doesn't change.</span>
        {s.err && <span className="pf-err" role="alert">{s.err}</span>}
        <button className="btn-1 pf-save" disabled={s.busy} onClick={submit}>{s.busy ? "SAVING…" : "SAVE"}</button>
      </div>
    </WindowSheet>
  );
}

export function InjuryWindow({ injury, save, onClose }: { injury: string; save: (v: string) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState(injury);
  const s = useSave(() => save(cleanInjury(text)), onClose);
  return (
    <WindowSheet title="Injuries or pain" onClose={onClose} short>
      <div className="pf-form left">
        <label className="pf-q" htmlFor="pf-injury"><span className="t">What hurts, and since when?</span></label>
        <textarea id="pf-injury" data-autofocus className="pf-ta" maxLength={INJURY_MAX} placeholder="Left knee, sore since Monday"
          value={text} onChange={(e) => setText(e.target.value)} />
        <span className="pf-hint">Leave it empty if nothing hurts.</span>
        <span className="pf-line">Your next week won't be planned automatically. You plan it with your coach instead.</span>
        {s.err && <span className="pf-err" role="alert">{s.err}</span>}
        <button className="btn-1 pf-save" disabled={s.busy} onClick={() => void s.run()}>{s.busy ? "SAVING…" : "SAVE"}</button>
      </div>
    </WindowSheet>
  );
}

function Gives({ rows }: { rows: [string, string][] }) {
  return (
    <div className="pf-gives">
      <h2 className="scw-h2">WHAT IT GIVES YOU</h2>
      {rows.map(([a, b]) => <div key={a} className="r"><span>{a}</span><b>{b}</b></div>)}
    </div>
  );
}

export function PolarWindow({ c, now, onClose }: { c: Conn | null; now: Date; onClose: () => void }) {
  const w = c ? polarWindow(c, now) : { status: "—", line: "Could not check Polar. Are you online?" };
  return (
    <WindowSheet title="Polar" onClose={onClose}>
      <div className="pf-status"><span className="h">{w.status}</span><span className="l">{w.line}</span></div>
      <Gives rows={[["Sleep score and stages", "Sleep"], ["Heart rhythm (HRV)", "Recovery"], ["Sleeping heart rate", "Recovery"]]} />
    </WindowSheet>
  );
}

export function StravaWindow({ c, onClose }: { c: Conn | null; onClose: () => void }) {
  const w = c ? stravaWindow(c) : { status: "—", line: "Could not check Strava. Are you online?" };
  return (
    <WindowSheet title="Strava" onClose={onClose}>
      <div className="pf-status"><span className="h">{w.status}</span><span className="l">{w.line}</span></div>
      <Gives rows={[["Your finished runs", "Log"]]} />
    </WindowSheet>
  );
}

export function WatchWindow({ athleteId, onCodes, onClose }: { athleteId: string; onCodes: (c: WatchCode[]) => void; onClose: () => void }) {
  return (
    <WindowSheet title="HYROX watch app" onClose={onClose}>
      <WatchCodes athleteId={athleteId} onChange={onCodes} />
    </WindowSheet>
  );
}
