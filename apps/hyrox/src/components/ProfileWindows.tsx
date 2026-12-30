// Profile windows (scores handoff 06-10): edit Age, Body weight, Training week, Injuries; Polar and Strava status and
// sign-in (phase 4, part C), Garmin key, watch codes.
// SAVE writes, closes and updates the row; X closes without saving; a failed save keeps what was typed.
import { useState } from "react";
import type { Conn } from "../../supabase/functions/_shared/connections";
import {
  DAYS, DAY_LETTER, DEFAULT_SESSION, INJURY_MAX, PLACE_LABEL, ageOn, cleanInjury, garminWindow, parseBirthday, parseWeight, polarWindow, signinActions, stepMinutes,
  stravaWindow, type SigninProvider, toggleDay, validateWeek, weightText, type Day, type Place, type ProfileRow, type WeightUnit,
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

/** Set once: the age is worked out from it every day. The phone's own date picker. */
export function BirthdayWindow({ birth, today, save, onClose }: {
  birth: string | null; today: string; save: (v: string) => Promise<void>; onClose: () => void;
}) {
  const [text, setText] = useState(birth ?? "");
  const p = parseBirthday(text, today);
  const s = useSave(async () => { if (p.ok) await save(p.value); }, onClose);
  const submit = () => { if (!p.ok) { s.setErr(p.error); return; } void s.run(); };
  return (
    <WindowSheet title="Birthday" onClose={onClose} short>
      <form className="pf-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <input data-autofocus className="pf-date" type="date" aria-label="Birthday" value={text} max={today}
          onChange={(e) => { setText(e.target.value); s.setErr(""); }} />
        <span className="pf-age">{p.ok ? `${ageOn(p.value, today)} years old` : "\u00a0"}</span>
        <span className="pf-line">Set it once: your age updates by itself. Used to compare your endurance in the Fitness score.</span>
        {s.err && <span className="pf-err" role="alert">{s.err}</span>}
        <button className="btn-1 pf-save" type="submit" disabled={s.busy}>{s.busy ? "SAVING…" : "SAVE"}</button>
      </form>
    </WindowSheet>
  );
}

/** Typed in kg or lbs (the choice is kept); saved in kg. */
export function WeightWindow({ kg, unit, save, onClose }: {
  kg: number | null; unit: WeightUnit; save: (kg: number, unit: WeightUnit) => Promise<void>; onClose: () => void;
}) {
  const [u, setU] = useState<WeightUnit>(unit);
  const [text, setText] = useState(weightText(kg, unit));
  const s = useSave(async () => {
    const p = parseWeight(text, u);
    if (p.ok) await save(p.value, u);
  }, onClose);
  const submit = () => {
    const p = parseWeight(text, u);
    if (!p.ok) { s.setErr(p.error); return; }
    void s.run();
  };
  /** Switching the unit converts what is typed, so the same weight stays on screen. */
  const switchTo = (next: WeightUnit) => {
    if (next === u) return;
    const p = parseWeight(text, u);
    if (p.ok) setText(weightText(p.value, next));
    setU(next);
    s.setErr("");
  };
  return (
    <WindowSheet title="Body weight" onClose={onClose} short>
      <form className="pf-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="pf-units" role="group" aria-label="Unit">
          {(["kg", "lbs"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={u === k} onClick={() => switchTo(k)}>{k}</button>
          ))}
        </div>
        <label className="pf-num">
          <input data-autofocus aria-label="Body weight" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)}
            enterKeyHint="done" autoComplete="off" />
          <span className="u">{u}</span>
        </label>
        <span className="pf-line">Used to compare your lifts in the Fitness score.</span>
        {s.err && <span className="pf-err" role="alert">{s.err}</span>}
        <button className="btn-1 pf-save" type="submit" disabled={s.busy}>{s.busy ? "SAVING…" : "SAVE"}</button>
      </form>
    </WindowSheet>
  );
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

type Done = { ok: true } | { ok: false; message: string };
export interface SigninProps {
  /** Opens the provider's sign-in page (the app leaves for it); a message when the address can't be had. */
  signIn: () => Promise<Done>;
  disconnect: () => Promise<Done>;
}

/** SIGN IN AGAIN (or CONNECT) and a Disconnect that asks once (screen 09). The phone signs in on the provider's page;
 *  the token goes to the server, never to the app. */
function Signin({ p, c, signIn, disconnect }: { p: SigninProvider; c: Conn } & SigninProps) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sure, setSure] = useState(false);
  const a = signinActions(p, c);
  const go = async () => {
    setBusy(true); setErr("");
    const r = await signIn();
    if (!r.ok) { setErr(r.message); setBusy(false); } // ok: the phone is on the provider's page now
  };
  const remove = async () => {
    setBusy(true); setErr("");
    const r = await disconnect();
    if (!r.ok) setErr(r.message);
    setSure(false); setBusy(false);
  };
  return (
    <div className="pf-foot pf-signin">
      {err && <span className="pf-err" role="alert">{err}</span>}
      {sure && a.confirm ? (
        <div className="pf-confirm" role="group" aria-label={`Disconnect ${p === "polar" ? "Polar" : "Strava"}?`}>
          <span className="pf-line">{a.confirm}</span>
          <button className="btn-1 pf-save" disabled={busy} onClick={() => void remove()}>{busy ? "DISCONNECTING…" : "DISCONNECT"}</button>
          <button className="btn-2 pf-save" disabled={busy} onClick={() => setSure(false)}>{a.keep}</button>
        </div>
      ) : (
        <>
          {a.note && <span className="pf-note">{a.note}</span>}
          <button className={`${c.state === "none" ? "btn-1" : "btn-2"} pf-save`} disabled={busy} onClick={() => void go()}>
            {busy ? "OPENING…" : a.button}
          </button>
          {a.confirm && <button className="pf-textbtn" disabled={busy} onClick={() => setSure(true)}>Disconnect</button>}
        </>
      )}
    </div>
  );
}

export function PolarWindow({ c, now, onClose, ...act }: { c: Conn | null; now: Date; onClose: () => void } & SigninProps) {
  const w = c ? polarWindow(c, now) : { status: "—", line: "Could not check Polar. Are you online?" };
  return (
    <WindowSheet title="Polar" onClose={onClose}>
      <div className="pf-status"><span className="h">{w.status}</span><span className="l">{w.line}</span></div>
      <Gives rows={[["Sleep score and stages", "Sleep"], ["Heart rhythm (HRV)", "Recovery"], ["Sleeping heart rate", "Recovery"]]} />
      {c && <Signin p="polar" c={c} {...act} />}
    </WindowSheet>
  );
}

export function StravaWindow({ c, onClose, ...act }: { c: Conn | null; onClose: () => void } & SigninProps) {
  const w = c ? stravaWindow(c) : { status: "—", line: "Could not check Strava. Are you online?" };
  return (
    <WindowSheet title="Strava" onClose={onClose}>
      <div className="pf-status"><span className="h">{w.status}</span><span className="l">{w.line}</span></div>
      <Gives rows={[["Your finished runs", "Log"]]} />
      {c && <Signin p="strava" c={c} {...act} />}
    </WindowSheet>
  );
}

/** Garmin (handoff 10): paste a Personal API key; the server tests it and keeps it only when it works. The key is
 *  sent once over HTTPS, never stored on the phone, and the box is emptied after sending. */
export function GarminWindow({ c, connect, disconnect, onClose }: {
  c: Conn | null;
  connect: (key: string) => Promise<{ ok: true; garmin: Conn } | { ok: false; message: string }>;
  disconnect: () => Promise<{ ok: true; garmin: Conn } | { ok: false; message: string }>;
  onClose: () => void;
}) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sure, setSure] = useState(false);
  const w = c ? garminWindow(c) : { status: "—", line: "Could not check Garmin. Are you online?", askKey: false };
  const send = async () => {
    if (!key.trim()) { setErr("Paste your key first."); return; }
    setBusy(true); setErr("");
    const r = await connect(key.trim());
    setKey(""); // never kept, whatever the answer
    if (!r.ok) setErr(r.message);
    setBusy(false);
  };
  const remove = async () => {
    setBusy(true); setErr("");
    const r = await disconnect();
    if (!r.ok) setErr(r.message);
    setSure(false); setBusy(false);
  };
  return (
    <WindowSheet title="Garmin" onClose={onClose}>
      <div className="pf-status"><span className="h">{w.status}</span><span className="l">{w.line}</span></div>
      {w.askKey ? (
        <form className="pf-garmin" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <ol className="pf-steps">
            <li><b>1</b><span>On a computer, open Garmin Connect, then Settings, then Personal API.</span></li>
            <li><b>2</b><span>Create a key that lasts one year. Garmin shows it only once, so copy it right away.</span></li>
            <li><b>3</b><span>Paste it here.</span></li>
          </ol>
          <label className="pf-q" htmlFor="pf-garmin-key"><span className="t">Garmin key</span></label>
          <input id="pf-garmin-key" className="pf-key" type="text" placeholder="Paste your key" value={key}
            autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            onChange={(e) => { setKey(e.target.value); setErr(""); }} />
          <span className="pf-hint">Kept in your private database, never on this phone. The app can't show it again.</span>
          {err && <span className="pf-err" role="alert">{err}</span>}
          <button className="btn-1 pf-save" type="submit" disabled={busy}>{busy ? "TESTING…" : "TEST AND CONNECT"}</button>
        </form>
      ) : c ? (
        <>
          <Gives rows={[["VO2max", "Fitness"]]} />
          {err && <span className="pf-err" role="alert">{err}</span>}
          {sure ? (
            <div className="pf-confirm" role="group" aria-label="Disconnect Garmin?">
              <span className="pf-line">Disconnect Garmin? Your saved VO2max values stay.</span>
              <button className="btn-1 pf-save" disabled={busy} onClick={() => void remove()}>{busy ? "DISCONNECTING…" : "DISCONNECT"}</button>
              <button className="btn-2 pf-save" disabled={busy} onClick={() => setSure(false)}>KEEP GARMIN</button>
            </div>
          ) : (
            <button className="btn-2 pf-save" onClick={() => setSure(true)}>DISCONNECT</button>
          )}
        </>
      ) : null}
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
