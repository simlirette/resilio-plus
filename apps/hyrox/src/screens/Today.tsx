// Today (scores handoff 01): block or race header, plan notice, scores card, today's session card(s) + START, Tomorrow, run this week.
import { useMemo } from "react";
import { addDays, dayLabel } from "../lib/dates";
import { movedLine } from "../lib/overrides";
import { planNotice, sessionsOn, weekIndexOf } from "../lib/plan";
import {
  cardMeta, dayTitle, hyroxPreview, raceHeader, runKm, runPreview, selfPreview, sortDay, todayPreview, tomorrowText, type PreviewRow,
} from "../lib/planview";
import type { BankRow } from "../lib/bank";
import { todayScores } from "../lib/todayscores";
import type { WellnessData } from "../lib/wellnessdata";
import type { HyroxSession, RunWorkout, SessionRef, StrengthSession } from "../lib/types";
import { Icon } from "../components/Icon";
import ScoresCard from "../components/ScoresCard";
import SyncBadge from "../components/SyncBadge";
import SessionAction, { type ActionHandlers } from "../components/SessionAction";
import { Title } from "../components/workout/parts";
import { useApp } from "../state/AppState";
import type { SyncStatus } from "../lib/sync";

const SYNC: Record<SyncStatus, string> = { ok: "Saved", saving: "Saving…", offline: "Offline · saved on this phone", error: "Not saved · retrying" };

export function SyncMini() {
  const { sync } = useApp();
  return <span className={`sync-mini ${sync === "error" ? "err" : ""}`} role="status">{SYNC[sync]}</span>;
}

export function NoPlan() {
  const { loaded, refresh } = useApp();
  return (
    <div className="rest-card">
      {loaded ? <>No plan on this phone yet. It loads once you're online.
        <div style={{ marginTop: 12 }}><button className="btn-2" style={{ width: "100%" }} onClick={() => void refresh()}>TRY AGAIN</button></div></>
        : "Loading your plan…"}
    </div>
  );
}

/** A session the athlete planned (not started yet) gets a pencil after its title: it opens the builder. */
const editable = (s: SessionRef, logs: ReturnType<typeof useApp>["logs"]) =>
  logs[s.logId]?.status === "planned" && !logs[s.logId].deleted;

function Card({ s, today, onEdit }: { s: SessionRef; today: string; onEdit?: () => void }) {
  const { logs } = useApp();
  let rows: PreviewRow[] = [];
  let more = "";
  if (s.byYou && logs[s.logId]) ({ rows, more } = selfPreview(logs[s.logId]));
  else if (s.planned && s.kind === "strength") ({ rows, more } = todayPreview(s.planned as StrengthSession));
  else if (s.planned && s.kind === "hyrox") ({ rows, more } = hyroxPreview(s.planned as HyroxSession));
  else if (s.planned) rows = runPreview(s.planned as RunWorkout);
  return (
    <section className="tcard" aria-label={s.title}>
      <div className="tcard-head"><span className="d">{dayTitle(today)}</span><span className="m">{cardMeta(s)}</span></div>
      <h2 className="tcard-title"><span className="t">{s.title}</span>
        {onEdit && <button className="tcard-pen" aria-label="Edit the plan" onClick={onEdit}><Icon name="pencil" size={20} color="var(--text-3)" /></button>}
      </h2>
      {s.movedFrom && <span className="moved-line">{movedLine(s)}</span>}
      <div className="tcard-rows">
        {rows.map((r, i) => <div className="r" key={i}><span><Title title={r.name} /></span><span>{r.target}</span></div>)}
        {more ? <span className="more">{more}</span> : <span className="pad" />}
      </div>
    </section>
  );
}

export default function Today({ today, onNew, onDetail, onSettings, wellness, bank, ...act }: {
  today: string; onNew: () => void; onDetail: (s: SessionRef) => void; onSettings: () => void;
  wellness: WellnessData | null; bank: BankRow[];
} & ActionHandlers) {
  const { plan, logs } = useApp();
  const scores = useMemo(() => todayScores(wellness, logs, bank, today, new Date()), [wellness, logs, bank, today]);
  if (!plan) return <div className="scr"><div className="head-row"><h1 className="race-name">{dayLabel(today).toUpperCase()}</h1><SyncMini /></div><NoPlan /></div>;
  const h = raceHeader(plan, today);
  const list = sortDay(sessionsOn(plan, logs, today));
  const tomorrow = sortDay(sessionsOn(plan, logs, addDays(today, 1)));
  const wi = weekIndexOf(plan, today);
  const week = wi >= 0 ? plan.weeks[wi] : null;
  const km = week ? runKm(week, logs) : null;
  const notice = planNotice(plan, today, new Date().getHours(), list.length > 0);

  return (
    <div className="scr">
      <div className="head-row">
        <div className="head-col"><h1 className="race-name">{h.name}</h1><span className="race-date">{h.date}</span></div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <SyncBadge />
          <button aria-label="Settings" onClick={onSettings} style={{ width: 44, height: 44, background: "none", border: 0, color: "var(--text-3)" }}><Icon name="watch" size={22} /></button>
        </div>
      </div>
      {h.hasRace && (
        <div className="countdown">
          <span className="n">{h.days}</span><div className="div" /><span className="k">DAYS<br />TO RACE</span>
        </div>
      )}
      <div className="blockp">
        {h.hasRace && <div className="row1"><span className="b">{h.block}</span><span className="u">{h.until}</span></div>}
        <div className="bar"><div className="fill" style={{ width: `${h.pct}%` }} /></div>
      </div>
      {notice && (
        <section className="notice" role="status" aria-label={notice.title}>
          <h2><Icon name="info" size={20} />{notice.title}</h2>
          <p>{notice.text}</p>
        </section>
      )}
      <ScoresCard t={scores} today={today} />

      {list.length ? list.map((s) => (
        <div key={s.id} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Card s={s} today={today} onEdit={editable(s, logs) ? () => act.onOpen(s) : undefined} />
          <SessionAction s={s} today={today} pencil={editable(s, logs)} {...act} />
        </div>
      )) : <div className="rest-card">Rest day. Nothing planned today.</div>}

      {tomorrow.length > 0 && (
        <button className="tomorrow" onClick={() => onDetail(tomorrow[0])}>
          <span className="k">TOMORROW</span><span className="t">{tomorrowText(tomorrow)}</span>
          <Icon name="chevron-right" size={16} color="var(--text-3)" />
        </button>
      )}
      <button className="dashed lg" onClick={onNew}>+ New session</button>

      {week && km && (
        <div className="wk-rows">
          <div className="wk-row"><span className="k">Run this week</span>
            <span className="v">{km.actual ?? 0}<small>{km.planned != null ? ` / ${km.planned} km` : " km"}</small></span></div>
          {h.hasRace && <div className="wk-row"><span className="k">Race run pace</span>
            <span className={`v ${h.racePace ? "" : "none"}`}>{h.racePace ?? "—"}<small> /km</small></span></div>}
        </div>
      )}
    </div>
  );
}
