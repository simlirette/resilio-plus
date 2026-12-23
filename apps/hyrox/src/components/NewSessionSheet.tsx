// "+ New session" (Today, Plan): first WHAT (LOG NOW · PLAN · CREATE), then the rest. A run can only be logged.
// LOG NOW / PLAN start from Empty or a saved session (a copy); CREATE builds a saved session ("My sessions").
import { useEffect, useState } from "react";
import { addDays, dayLabel } from "../lib/dates";
import type { ExtraKind } from "../lib/logs";
import { templateList, usableTemplates } from "../lib/templates";
import type { SessionTemplate } from "../lib/types";
import { useApp } from "../state/AppState";
import { Icon } from "./Icon";
import { Sheet2 } from "./workout/parts";

export const PLAN_DAYS = 14;
type Mode = "now" | "plan" | "create";
type GymKind = SessionTemplate["kind"];

export interface NewSessionHandlers {
  onNow: (kind: ExtraKind, templateId: string | null) => void;
  onPlan: (date: string, kind: GymKind, name: string, templateId: string | null) => void;
  onCreate: (kind: GymKind, name: string) => void;
  onEdit: (templateId: string) => void;
}

const MODES: { m: Mode; label: string; help: string }[] = [
  { m: "now", label: "LOG NOW", help: "Start it now, or add a run from Strava" },
  { m: "plan", label: "PLAN", help: "Put a session on a day, START it then" },
  { m: "create", label: "CREATE", help: "Build a session to reuse (My sessions)" },
];

function Kinds({ kind, set, run }: { kind: ExtraKind; set: (k: ExtraKind) => void; run: boolean }) {
  return (
    <div className={`kinds2 ${run ? "" : "two"}`} role="radiogroup" aria-label="Session type">
      <button role="radio" aria-checked={kind === "strength"} onClick={() => set("strength")}>
        <Icon name="dumbbell" size={30} />
        <span className="lab"><b>LIFTING</b><span>Exercises and sets</span></span>
      </button>
      <button role="radio" aria-checked={kind === "hyrox"} onClick={() => set("hyrox")}>
        <span aria-hidden="true" className="h34">H</span>
        <span className="lab"><b>HYROX</b><span>Stations and rounds</span></span>
      </button>
      {run && (
        <button role="radio" aria-checked={kind === "run"} onClick={() => set("run")}>
          <Icon name="shoe" size={30} />
          <span className="lab"><b>RUN</b><span>From Strava or by hand</span></span>
        </button>
      )}
    </div>
  );
}

function Sources({ list, pick, set }: { list: SessionTemplate[]; pick: string | null; set: (id: string | null) => void }) {
  return (
    <div className="ns-src" role="radiogroup" aria-label="Start from">
      <button role="radio" aria-checked={pick == null} className={pick == null ? "sel" : ""} onClick={() => set(null)}>
        <b>Empty</b><span>Add exercises as you go</span>
      </button>
      {list.map((t) => (
        <button key={t.id} role="radio" aria-checked={pick === t.id} className={pick === t.id ? "sel" : ""} onClick={() => set(t.id)}>
          <b>{t.title}</b><span>Saved session · {count(t)}</span>
        </button>
      ))}
    </div>
  );
}

const count = (t: SessionTemplate) => {
  const n = t.kind === "hyrox" ? (t.payload.items ?? []).filter((x) => !x.section && x.round === 1 && (x.set ?? 1) === 1).length : (t.payload.exercises ?? []).length;
  return `${n} ${t.kind === "hyrox" ? "station" : "exercise"}${n === 1 ? "" : "s"}`;
};

export default function NewSessionSheet({ open, today, day, onClose, ...h }: {
  open: boolean; today: string; day: string; onClose: () => void;
} & NewSessionHandlers) {
  const { templates } = useApp();
  const days = Array.from({ length: PLAN_DAYS }, (_, i) => addDays(today, i));
  const [mode, setMode] = useState<Mode | null>(null);
  const [kind, setKind] = useState<ExtraKind>("strength");
  const [date, setDate] = useState(today);
  const [tpl, setTpl] = useState<string | null>(null);
  const [name, setName] = useState("");
  useEffect(() => {
    if (!open) return;
    setMode(null); setKind("strength"); setTpl(null); setName("");
    setDate(days.includes(day) ? day : today);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickKind = (k: ExtraKind) => { setKind(k); setTpl(null); };
  const gym: GymKind = kind === "hyrox" ? "hyrox" : "strength";
  const list = usableTemplates(templates, gym);
  // A saved session deleted elsewhere while the sheet is open is no longer offered or used.
  const chosen = tpl ? list.find((t) => t.id === tpl) ?? null : null;
  const pickId = chosen?.id ?? null;
  const title = mode === "now" ? "Log now" : mode === "plan" ? "Plan a session" : mode === "create" ? "Create a session" : "New session";

  return (
    <Sheet2 open={open} onClose={onClose} label="New session">
      <div className="sh-head">
        {mode && <button className="quiet-link ns-back" onClick={() => setMode(null)}>‹ Back</button>}
        <h2 className="sh-title">{title}</h2>
        {!mode && <span className="sh-sub">Something the plan didn't include. The coach sees it once it's done.</span>}
      </div>

      {!mode && (
        <div className="ns-modes" role="group" aria-label="What">
          {MODES.map((x) => (
            <button key={x.m} onClick={() => { setMode(x.m); if (x.m !== "now" && kind === "run") pickKind("strength"); }}>
              <b>{x.label}</b><span>{x.help}</span><Icon name="chevron-right" size={18} color="var(--text-3)" />
            </button>
          ))}
        </div>
      )}

      {mode === "plan" && (
        <div className="plan-days" role="radiogroup" aria-label="Day">
          {days.map((d) => (
            <button key={d} role="radio" aria-checked={date === d} aria-label={`${dayLabel(d)}${d === today ? ", today" : ""}`}
              className={`pday ${date === d ? "sel" : ""}`} onClick={() => setDate(d)}>
              <span className="w">{d === today ? "TODAY" : dayLabel(d).split(" ")[0].toUpperCase()}</span>
              <span className="n">{dayLabel(d).split(" ").slice(1).join(" ")}</span>
            </button>
          ))}
        </div>
      )}
      {mode && <Kinds kind={kind} set={pickKind} run={mode === "now"} />}
      {(mode === "now" || mode === "plan") && kind !== "run" && <Sources list={list} pick={pickId} set={setTpl} />}
      {(mode === "plan" || mode === "create") && (
        <input className="plan-name" aria-label={mode === "create" ? "Name" : "Name (optional)"} autoComplete="off" value={name}
          placeholder={mode === "create" ? "Name, e.g. Push A" : chosen ? chosen.title : "Name (optional), e.g. Push"}
          onChange={(e) => setName(e.target.value)} />
      )}

      {mode && (
        <div className="sh-btns">
          <button className="btn-2" onClick={onClose}>CANCEL</button>
          {mode === "now" && (kind === "run"
            ? <button className="btn-1" onClick={() => h.onNow("run", null)}>LOG RUN</button>
            : <button className="btn-1" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}
              onClick={() => h.onNow(kind, pickId)}><Icon name="start" size={16} color="var(--on-accent)" />START</button>)}
          {mode === "plan" && <button className="btn-1" onClick={() => h.onPlan(date, gym, name, pickId)}>PLAN IT</button>}
          {mode === "create" && <button className="btn-1" disabled={!name.trim()} onClick={() => h.onCreate(gym, name)}>CREATE</button>}
        </div>
      )}

      {mode === "create" && templateList(templates).length > 0 && (
        <section className="ns-mine" aria-label="My sessions">
          <span className="lbl15">MY SESSIONS</span>
          {templateList(templates).map((t) => (
            <button key={t.id} className="wrow next" onClick={() => h.onEdit(t.id)}>
              <span className="nm">{t.title}</span><span className="meta">{t.kind === "hyrox" ? "HYROX" : "Lifting"} · {count(t)}</span>
            </button>
          ))}
        </section>
      )}
    </Sheet2>
  );
}
