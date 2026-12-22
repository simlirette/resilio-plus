// What is waiting in the outbox, in words for the sync badge sheet.
import type { OutboxEntry } from "./store";

export function outboxLabel(e: OutboxEntry): { title: string; sub: string } {
  if (e.type === "log") {
    const l = e.row;
    return { title: l.title || "Session", sub: `${l.date}${l.deleted ? " · discarded" : l.status === "done" ? " · done" : l.status === "missed" ? " · missed" : l.status === "planned" ? " · planned" : " · in progress"}` };
  }
  if (e.type === "override") return { title: "Moved session", sub: `to ${e.row.new_date}` };
  if (e.type === "template") return { title: e.row.title || "Saved session", sub: e.row.deleted ? "saved session · deleted" : "saved session" };
  return { title: "Note for the coach", sub: e.row.screen };
}
