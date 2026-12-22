// Sync engine: push the outbox (upserts, last-write-wins on updated_at), pull plan + logs.
// The network part sits behind `Remote` so it can be faked in tests.
import { mergeOverrides } from "./overrides";
import { isNewer, type Feedback, type Store } from "./store";
import { mergeTemplates } from "./templates";
import type { LogMap, OverrideMap, Plan, SessionLog, SessionOverride, SessionTemplate, TemplateMap } from "./types";

export type SyncStatus = "ok" | "saving" | "offline" | "error";

export type LogRow = SessionLog & { athlete_id: string };
export type FeedbackRow = Feedback & { athlete_id: string };
export type OverrideRow = SessionOverride & { athlete_id: string };
export type TemplateRow = SessionTemplate & { athlete_id: string };
export interface RemoteSnapshot { athleteId: string; plan: Plan | null; logs: SessionLog[]; overrides?: SessionOverride[]; templates?: SessionTemplate[] }

export interface Remote {
  upsertLogs(rows: LogRow[]): Promise<void>;
  upsertOverrides(rows: OverrideRow[]): Promise<void>;
  /** false = the table is not there yet: the rows stay queued. */
  upsertTemplates(rows: TemplateRow[]): Promise<boolean>;
  insertFeedback(rows: FeedbackRow[]): Promise<void>;
  fetchAll(): Promise<RemoteSnapshot>;
}

export function mergeRemote(local: LogMap, remote: SessionLog[], pendingIds: Set<string>): LogMap {
  const out: LogMap = { ...local };
  for (const r of remote) {
    const cur = out[r.id];
    if (pendingIds.has(r.id) && cur) continue;
    if (!cur || !isNewer(cur, r)) out[r.id] = r;
  }
  return out;
}

const pendingLogIds = (keys: string[]) =>
  new Set(keys.filter((k) => k.startsWith("log:")).map((k) => k.slice(4)));

export interface SyncOptions {
  store: Store;
  remote: Remote;
  isOnline: () => boolean;
  onStatus: (s: SyncStatus) => void;
}

const BACKOFF = [5_000, 15_000, 30_000, 60_000];

export function createSync({ store, remote, isOnline, onStatus }: SyncOptions) {
  let running: Promise<boolean> | null = null;
  let again = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => { if (timer) clearTimeout(timer); timer = null; };
  const schedule = (ms = 700) => { clearTimer(); timer = setTimeout(() => { timer = null; void push(); }, ms); };

  async function pushOnce(): Promise<boolean> {
    const entries = await store.outbox();
    if (!entries.length) { onStatus("ok"); return true; }
    if (!isOnline()) { onStatus("offline"); return false; }
    const athleteId = await store.getKV<string>("athleteId");
    if (!athleteId) { onStatus("saving"); return false; } // first pull not done yet
    onStatus("saving");
    try {
      const logs = entries.flatMap((e) => (e.type === "log" ? [{ ...e.row, athlete_id: athleteId }] : []));
      const fbs = entries.flatMap((e) => (e.type === "feedback" ? [{ ...e.row, athlete_id: athleteId }] : []));
      const ovs = entries.flatMap((e) => (e.type === "override" ? [{ ...e.row, athlete_id: athleteId }] : []));
      if (logs.length) await remote.upsertLogs(logs);
      const tps = entries.flatMap((e) => (e.type === "template" ? [{ ...e.row, athlete_id: athleteId }] : []));
      if (ovs.length) await remote.upsertOverrides(ovs);
      const tplsStored = tps.length ? await remote.upsertTemplates(tps) : true;
      if (fbs.length) await remote.insertFeedback(fbs);
      for (const e of entries) if (e.type !== "template" || tplsStored) await store.dequeueIfSame(e.key, e.stamp);
      failures = 0;
      // Saved sessions waiting for their table are retried on the next edit or minute tick, not in a loop.
      const left = (await store.outbox()).filter((e) => tplsStored || e.type !== "template");
      if (left.length) { onStatus("saving"); schedule(0); } else onStatus("ok");
      return true;
    } catch (err) {
      console.warn("[hyrox] push failed", err);
      onStatus("error");
      schedule(BACKOFF[Math.min(failures++, BACKOFF.length - 1)]);
      return false;
    }
  }

  function push(): Promise<boolean> {
    if (running) { again = true; return running; }
    running = pushOnce().finally(() => {
      running = null;
      if (again) { again = false; schedule(0); }
    });
    return running;
  }

  async function pull(): Promise<{ plan: Plan | null; logs: LogMap; overrides: OverrideMap; templates: TemplateMap } | null> {
    if (!isOnline()) { onStatus("offline"); return null; }
    try {
      const snap = await remote.fetchAll();
      await store.putKV("athleteId", snap.athleteId);
      if (snap.plan) await store.putPlan(snap.plan);
      const keys = (await store.outbox()).map((e) => e.key);
      const pending = pendingLogIds(keys);
      await store.applyRemote(snap.logs, pending);
      const pendingOv = new Set(keys.filter((k) => k.startsWith("ov:")).map((k) => k.slice(3)));
      const overrides = mergeOverrides(await store.getOverrides(), snap.overrides ?? [], pendingOv);
      await store.putOverrides(overrides);
      const pendingTp = new Set(keys.filter((k) => k.startsWith("tp:")).map((k) => k.slice(3)));
      const templates = mergeTemplates(await store.getTemplates(), snap.templates ?? [], pendingTp);
      await store.putTemplates(templates);
      return { plan: snap.plan ?? (await store.getPlan()), logs: await store.getLogs(), overrides, templates };
    } catch (err) {
      console.warn("[hyrox] pull failed", err);
      onStatus("error");
      return null;
    }
  }

  return { push, pull, schedule, stop: clearTimer };
}
