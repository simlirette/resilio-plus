// Saved sessions ("My sessions", table session_templates): built in the planning screen, used by copy.
import { newSelfPlan } from "./logs";
import { stampMs } from "./store";
import type { SessionLog, SessionTemplate, TemplateMap } from "./types";

const DEFAULT_TITLE: Record<SessionTemplate["kind"], string> = { strength: "Lifting session", hyrox: "HYROX session" };

export function newTemplate(id: string, kind: SessionTemplate["kind"], name: string, now: string): SessionTemplate {
  return { id, kind, title: name.trim() || DEFAULT_TITLE[kind], payload: kind === "hyrox" ? { items: [] } : { exercises: [] },
    deleted: false, updated_at: now };
}

/** The saved session as a planned log, so the planning screen can edit it (ids and dates are not stored back). */
export function templateAsLog(t: SessionTemplate, today: string): SessionLog {
  return { ...newSelfPlan(today, t.id, t.updated_at, t.kind, t.title), payload: structuredClone(t.payload) };
}

/** What the planning screen changed (exercises, targets, rounds; deleted = "Delete this saved session"). */
export function logToTemplate(t: SessionTemplate, l: SessionLog, now: string): SessionTemplate {
  return { ...t, title: l.title, payload: structuredClone(l.payload), deleted: l.deleted, updated_at: now };
}

/** A planned copy on `date`: later edits of the saved session never reach it. */
export function fromTemplate(t: SessionTemplate, date: string, id: string, now: string): SessionLog {
  return { ...newSelfPlan(date, id, now, t.kind, t.title), payload: structuredClone(t.payload) };
}

export const templateList = (m: TemplateMap, kind?: SessionTemplate["kind"]): SessionTemplate[] =>
  Object.values(m).filter((t) => !t.deleted && (!kind || t.kind === kind))
    .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));

/** What LOG NOW / PLAN can start from: saved sessions of that kind with at least one exercise or station. */
export const usableTemplates = (m: TemplateMap, kind: SessionTemplate["kind"]): SessionTemplate[] =>
  templateList(m, kind).filter((t) => (t.kind === "hyrox" ? (t.payload.items ?? []).length : (t.payload.exercises ?? []).length) > 0);

/** Pull: a saved session with a pending local edit stays; otherwise the newer updated_at wins. */
export function mergeTemplates(local: TemplateMap, remote: SessionTemplate[], pending: Set<string>): TemplateMap {
  const out = { ...local };
  for (const r of remote) {
    const cur = out[r.id];
    if (cur && pending.has(r.id)) continue;
    if (!cur || stampMs(cur.updated_at) <= stampMs(r.updated_at)) out[r.id] = r;
  }
  return out;
}
