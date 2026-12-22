// IndexedDB: cached plan + logs, and the outbox of writes waiting for the network.
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { LogMap, OverrideMap, Plan, SessionLog, SessionOverride, SessionTemplate, TemplateMap } from "./types";

/** Postgres returns microseconds; trim to milliseconds so every browser parses it. */
export const stampMs = (s: string) => Date.parse(s.replace(/(\.\d{3})\d+/, "$1"));
export const isNewer = (a: SessionLog, b: SessionLog) => stampMs(a.updated_at) > stampMs(b.updated_at);

export interface Feedback { id: string; text: string; screen: string; created_at: string }

export type OutboxEntry =
  | { key: string; type: "log"; stamp: string; row: SessionLog }
  | { key: string; type: "feedback"; stamp: string; row: Feedback }
  | { key: string; type: "override"; stamp: string; row: SessionOverride }
  | { key: string; type: "template"; stamp: string; row: SessionTemplate };

interface Schema extends DBSchema {
  kv: { key: string; value: unknown };
  logs: { key: string; value: SessionLog };
  outbox: { key: string; value: OutboxEntry };
}

export interface Store {
  getPlan(): Promise<Plan | null>;
  putPlan(p: Plan): Promise<void>;
  getKV<T>(k: string): Promise<T | undefined>;
  putKV(k: string, v: unknown): Promise<void>;
  getLogs(): Promise<LogMap>;
  /** Merge server logs into the cache: logs with a pending local edit are kept, else newer wins. */
  applyRemote(remote: SessionLog[], pendingIds: Set<string>): Promise<void>;
  /** Save a local edit: cache it and queue it for upload, in one transaction. */
  saveLog(l: SessionLog): Promise<void>;
  saveFeedback(f: Feedback): Promise<void>;
  /** The athlete's moves (session_overrides), cached in kv. */
  getOverrides(): Promise<OverrideMap>;
  putOverrides(m: OverrideMap): Promise<void>;
  /** Save a move locally and queue it, in one transaction. */
  saveOverride(o: SessionOverride): Promise<void>;
  /** Saved sessions (session_templates), cached in kv. */
  getTemplates(): Promise<TemplateMap>;
  putTemplates(m: TemplateMap): Promise<void>;
  /** Save a saved session locally and queue it, in one transaction. */
  saveTemplate(t: SessionTemplate): Promise<void>;
  outbox(): Promise<OutboxEntry[]>;
  /** Remove a queued entry only if it is still the copy that was uploaded. */
  dequeueIfSame(key: string, stamp: string): Promise<void>;
  clear(): Promise<void>;
}

export function openStore(name = "hyrox"): Store {
  let dbp: Promise<IDBPDatabase<Schema>> | null = null;
  const db = () => (dbp ??= openDB<Schema>(name, 1, {
    upgrade(d) {
      d.createObjectStore("kv");
      d.createObjectStore("logs", { keyPath: "id" });
      d.createObjectStore("outbox", { keyPath: "key" });
    },
  }));

  return {
    async getPlan() { return ((await (await db()).get("kv", "plan")) as Plan | undefined) ?? null; },
    async putPlan(p) { await (await db()).put("kv", p, "plan"); },
    async getKV<T>(k: string) { return (await (await db()).get("kv", k)) as T | undefined; },
    async putKV(k, v) { await (await db()).put("kv", v, k); },
    async getLogs() {
      const all = await (await db()).getAll("logs");
      return Object.fromEntries(all.map((l) => [l.id, l]));
    },
    async applyRemote(remote, pendingIds) {
      const tx = (await db()).transaction("logs", "readwrite");
      for (const r of remote) {
        if (pendingIds.has(r.id)) continue;
        const cur = await tx.store.get(r.id);
        if (!cur || !isNewer(cur, r)) await tx.store.put(r);
      }
      await tx.done;
    },
    async saveLog(l) {
      const tx = (await db()).transaction(["logs", "outbox"], "readwrite");
      await tx.objectStore("logs").put(l);
      await tx.objectStore("outbox").put({ key: `log:${l.id}`, type: "log", stamp: l.updated_at, row: l });
      await tx.done;
    },
    async saveFeedback(f) {
      await (await db()).put("outbox", { key: `fb:${f.id}`, type: "feedback", stamp: f.created_at, row: f });
    },
    async getOverrides() { return ((await (await db()).get("kv", "overrides")) as OverrideMap | undefined) ?? {}; },
    async putOverrides(m) { await (await db()).put("kv", m, "overrides"); },
    async saveOverride(o) {
      const tx = (await db()).transaction(["kv", "outbox"], "readwrite");
      const cur = ((await tx.objectStore("kv").get("overrides")) as OverrideMap | undefined) ?? {};
      await tx.objectStore("kv").put({ ...cur, [o.planned_session_id]: o }, "overrides");
      await tx.objectStore("outbox").put({ key: `ov:${o.planned_session_id}`, type: "override", stamp: o.updated_at, row: o });
      await tx.done;
    },
    async getTemplates() { return ((await (await db()).get("kv", "templates")) as TemplateMap | undefined) ?? {}; },
    async putTemplates(m) { await (await db()).put("kv", m, "templates"); },
    async saveTemplate(t) {
      const tx = (await db()).transaction(["kv", "outbox"], "readwrite");
      const cur = ((await tx.objectStore("kv").get("templates")) as TemplateMap | undefined) ?? {};
      await tx.objectStore("kv").put({ ...cur, [t.id]: t }, "templates");
      await tx.objectStore("outbox").put({ key: `tp:${t.id}`, type: "template", stamp: t.updated_at, row: t });
      await tx.done;
    },
    async outbox() { return (await db()).getAll("outbox"); },
    async dequeueIfSame(key, stamp) {
      const tx = (await db()).transaction("outbox", "readwrite");
      const e = await tx.store.get(key);
      if (e && e.stamp === stamp) await tx.store.delete(key);
      await tx.done;
    },
    async clear() {
      const tx = (await db()).transaction(["kv", "logs", "outbox"], "readwrite");
      await Promise.all([tx.objectStore("kv").clear(), tx.objectStore("logs").clear(), tx.objectStore("outbox").clear()]);
      await tx.done;
    },
  };
}
