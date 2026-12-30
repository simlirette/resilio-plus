// Profile tab (scores handoff 05): name, goal (set with the coach, read only), About you (edited here, read by the
// coach at its next pull) and Apps and devices (status; Garmin connects here with a key, Polar and Strava sign in here, phase 4).
import { useCallback, useEffect, useState } from "react";
import { Icon } from "../components/Icon";
import {
  BirthdayWindow, GarminWindow, InjuryWindow, PolarWindow, StravaWindow, WatchWindow, WeekWindow, WeightWindow,
} from "../components/ProfileWindows";
import { ageText, garminRow, goalLines, injuryText, polarRow, stravaRow, trainingText, watchRow, weightRow, type RowStatus } from "../lib/profile";
import { connectGarmin, disconnectGarmin, disconnectProvider, saveProfile, saveWeight, signinAddress, type ProfilePatch } from "../lib/profiledata";
import { supabase } from "../lib/supabase";
import type { WatchCode } from "../lib/watchcodes";
import { useApp } from "../state/AppState";
import { useProfile } from "../state/useProfile";

type Win = "age" | "weight" | "week" | "injury" | "polar" | "strava" | "garmin" | "watch";

function Row({ label, value, date, onOpen }: { label: string; value: string; date?: string | null; onOpen: () => void }) {
  return (
    <button className="pf-row" onClick={onOpen} aria-label={`${label}: ${value}${date ? `, ${date}` : ""}. Edit`}>
      <span className="k">{label}</span>
      <span className="v">{date && <small>{date}</small>}<b className={value === "Add" ? "add" : ""}>{value}</b></span>
      <Icon name="chevron-right" size={18} color="var(--text-3)" />
    </button>
  );
}

function Conn({ name, what, st, onOpen }: { name: string; what: string; st: RowStatus; onOpen: () => void }) {
  return (
    <button className="pf-conn" onClick={onOpen} aria-label={`${name}: ${st.text}. Details`}>
      <span className="l"><b>{name}</b><small>{what}</small></span>
      <span className={`r${st.ok ? " ok" : ""}`}>{st.ok && <Icon name="check" size={18} />}{st.text}</span>
    </button>
  );
}

export default function Profile({ today }: { today: string }) {
  const { plan } = useApp();
  const { data, offline, refresh, set } = useProfile();
  const [win, setWin] = useState<Win | null>(null);
  // back from the provider's sign-in page: read the new status
  useEffect(() => {
    const back = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [refresh]);
  const close = () => setWin(null);
  const onCodes = useCallback((codes: WatchCode[]) => set((d) => ({ ...d, codes })), [set]);

  if (!data) {
    return (
      <div className="scr">
        <h1 className="race-name">PROFILE</h1>
        <div className="rest-card">{offline ? "Your profile loads once you're online." : "Loading your profile…"}</div>
      </div>
    );
  }
  const p = data.profile;
  const goal = goalLines(plan?.goal, today);
  const unit = p?.weight_unit ?? "kg";
  const w = weightRow(data.weight, unit);
  const now = new Date();
  const setGarmin = (g: NonNullable<typeof data.conns>["garmin"]) =>
    set((d) => (d.conns ? { ...d, conns: { ...d.conns, garmin: g } } : d));
  const signin = (p: "polar" | "strava") => ({
    signIn: async () => {
      const r = await signinAddress(supabase, p, window.location.origin);
      if (r.ok) window.location.assign(r.url);
      return r.ok ? { ok: true as const } : r;
    },
    disconnect: async () => {
      const r = await disconnectProvider(supabase, p);
      if (r.ok) set((d) => (d.conns ? { ...d, conns: { ...d.conns, [p]: r.conn } } : d));
      return r.ok ? { ok: true as const } : r;
    },
  });
  const patch = async (x: ProfilePatch) => {
    const row = await saveProfile(supabase, data.athleteId, x);
    set((d) => ({ ...d, profile: row }));
  };

  return (
    <div className="scr pf">
      <div className="pf-head">
        <h1 className="race-name">{data.name.toUpperCase()}</h1>
        <span className="pf-sub">Your coach reads this to plan your week.</span>
      </div>

      <section className="pf-goal" aria-label="Goal">
        <div className="a"><span className="k">GOAL</span><span className="s">Set with your coach</span></div>
        <span className="t">{goal.title}</span>
        <span className="d">{goal.sub}</span>
      </section>

      <h2 className="pf-h2">ABOUT YOU</h2>
      <div className="pf-card">
        <Row label="Age" value={ageText(p?.birth_date, today)} onOpen={() => setWin("age")} />
        <Row label="Body weight" value={w.value} date={w.date} onOpen={() => setWin("weight")} />
        <Row label="Training week" value={trainingText(p)} onOpen={() => setWin("week")} />
        <Row label="Injuries or pain" value={injuryText(p ? p.injury : null)} onOpen={() => setWin("injury")} />
      </div>

      <h2 className="pf-h2">APPS AND DEVICES</h2>
      <div className="pf-card">
        <Conn name="Polar" what="Sleep and recovery" st={polarRow(data.conns?.polar ?? null, now)} onOpen={() => setWin("polar")} />
        <Conn name="Strava" what="Your finished runs" st={stravaRow(data.conns?.strava ?? null)} onOpen={() => setWin("strava")} />
        <Conn name="Garmin" what="VO2max for Fitness" st={garminRow(data.conns?.garmin ?? null)} onOpen={() => setWin("garmin")} />
        <Conn name="HYROX watch app" what="Your HYROX sessions" st={watchRow(data.codes)} onOpen={() => setWin("watch")} />
      </div>

      {win === "age" && <BirthdayWindow birth={p?.birth_date ?? null} today={today} save={(v) => patch({ birth_date: v })} onClose={close} />}
      {win === "weight" && <WeightWindow kg={data.weight?.kg ?? null} unit={unit} onClose={close} save={async (kg, u) => {
        const saved = await saveWeight(supabase, data.athleteId, today, kg);
        set((d) => ({ ...d, weight: saved }));
        if (u !== unit) await patch({ weight_unit: u });
      }} />}
      {win === "week" && <WeekWindow p={p} save={(v) => patch(v)} onClose={close} />}
      {win === "injury" && <InjuryWindow injury={p?.injury ?? ""} save={(v) => patch({ injury: v })} onClose={close} />}
      {win === "polar" && <PolarWindow c={data.conns?.polar ?? null} now={now} onClose={close} {...signin("polar")} />}
      {win === "strava" && <StravaWindow c={data.conns?.strava ?? null} onClose={close} {...signin("strava")} />}
      {win === "garmin" && <GarminWindow c={data.conns?.garmin ?? null} onClose={close}
        connect={async (key) => { const r = await connectGarmin(supabase, key); if (r.ok) setGarmin(r.garmin); return r; }}
        disconnect={async () => { const r = await disconnectGarmin(supabase); if (r.ok) setGarmin(r.garmin); return r; }} />}
      {win === "watch" && <WatchWindow athleteId={data.athleteId} onCodes={onCodes} onClose={close} />}
    </div>
  );
}
