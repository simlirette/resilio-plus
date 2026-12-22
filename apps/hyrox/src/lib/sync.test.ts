import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { log, PLAN } from "./fixtures";
import { openStore } from "./store";
import { createSync, mergeRemote, type Remote, type RemoteSnapshot } from "./sync";

let n = 0;
const fresh = () => openStore(`test-${++n}`);
const T = (m: number) => `2026-11-30T17:0${m}:00.000Z`;

function fakeRemote(over: Partial<Remote> = {}): Remote & { upserts: unknown[][] } {
  const upserts: unknown[][] = [];
  return {
    upserts,
    upsertLogs: vi.fn(async (rows) => { upserts.push(rows); }),
    upsertOverrides: vi.fn(async (rows) => { upserts.push(rows); }),
    upsertTemplates: vi.fn(async (rows) => { upserts.push(rows); return true; }),
    insertFeedback: vi.fn(async () => {}),
    fetchAll: vi.fn(async (): Promise<RemoteSnapshot> => ({ athleteId: "ath", plan: PLAN, logs: [] })),
    ...over,
  };
}

describe("store", () => {
  it("saves a log locally and coalesces the outbox per log", async () => {
    const s = fresh();
    await s.saveLog(log({ id: "a", updated_at: T(1) }));
    await s.saveLog(log({ id: "a", updated_at: T(2), notes: "v2" }));
    await s.saveLog(log({ id: "b", updated_at: T(1) }));
    const ob = await s.outbox();
    expect(ob.map((e) => e.key).sort()).toEqual(["log:a", "log:b"]);
    expect(ob.find((e) => e.key === "log:a")!.stamp).toBe(T(2));
    expect((await s.getLogs()).a.notes).toBe("v2");
  });

  it("dequeues only the copy that was sent", async () => {
    const s = fresh();
    await s.saveLog(log({ id: "a", updated_at: T(1) }));
    await s.saveLog(log({ id: "a", updated_at: T(2) }));
    await s.dequeueIfSame("log:a", T(1));
    expect(await s.outbox()).toHaveLength(1);
    await s.dequeueIfSame("log:a", T(2));
    expect(await s.outbox()).toHaveLength(0);
  });

  it("keeps plan and key-values", async () => {
    const s = fresh();
    expect(await s.getPlan()).toBeNull();
    await s.putPlan(PLAN);
    await s.putKV("athleteId", "ath");
    expect((await s.getPlan())!.plan_id).toBe("plan_test");
    expect(await s.getKV("athleteId")).toBe("ath");
  });
});

describe("mergeRemote", () => {
  it("pending local edits win; otherwise the newer updated_at wins", () => {
    const local = {
      a: log({ id: "a", updated_at: T(5), notes: "local" }),
      b: log({ id: "b", updated_at: T(5), notes: "local" }),
      c: log({ id: "c", updated_at: T(1), notes: "local" }),
      d: log({ id: "d", updated_at: T(1), notes: "local only" }),
    };
    const remote = [
      log({ id: "a", updated_at: "2026-11-30T17:09:00+00:00", notes: "remote" }), // pending → local kept
      log({ id: "b", updated_at: "2026-11-30T17:02:00+00:00", notes: "remote" }), // older → local kept
      log({ id: "c", updated_at: "2026-11-30T17:03:00.123456+00:00", notes: "remote" }), // newer → remote
      log({ id: "e", notes: "remote only" }),
    ];
    const m = mergeRemote(local, remote, new Set(["a"]));
    expect(m.a.notes).toBe("local");
    expect(m.b.notes).toBe("local");
    expect(m.c.notes).toBe("remote");
    expect(m.d.notes).toBe("local only");
    expect(m.e.notes).toBe("remote only");
  });
});

describe("sync engine", () => {
  it("pushes queued logs with the athlete id and clears them", async () => {
    const store = fresh(), remote = fakeRemote(), statuses: string[] = [];
    await store.putKV("athleteId", "ath");
    await store.saveLog(log({ id: "a", updated_at: T(1) }));
    const sync = createSync({ store, remote, isOnline: () => true, onStatus: (s) => statuses.push(s) });
    expect(await sync.push()).toBe(true);
    expect(remote.upserts[0]).toEqual([expect.objectContaining({ id: "a", athlete_id: "ath" })]);
    expect(await store.outbox()).toHaveLength(0);
    expect(statuses.at(-1)).toBe("ok");
  });

  it("keeps the outbox when offline or when the server fails", async () => {
    const store = fresh(), statuses: string[] = [];
    await store.putKV("athleteId", "ath");
    await store.saveLog(log({ id: "a", updated_at: T(1) }));
    const off = createSync({ store, remote: fakeRemote(), isOnline: () => false, onStatus: (s) => statuses.push(s) });
    expect(await off.push()).toBe(false);
    expect(statuses.at(-1)).toBe("offline");
    const bad = fakeRemote({ upsertLogs: vi.fn(async () => { throw new Error("500"); }) });
    const s2 = createSync({ store, remote: bad, isOnline: () => true, onStatus: (s) => statuses.push(s) });
    expect(await s2.push()).toBe(false);
    expect(statuses.at(-1)).toBe("error");
    expect(await store.outbox()).toHaveLength(1);
    s2.stop();
  });

  it("does not drop an edit made while the upload was in flight", async () => {
    const store = fresh();
    await store.putKV("athleteId", "ath");
    await store.saveLog(log({ id: "a", updated_at: T(1) }));
    const remote = fakeRemote({
      upsertLogs: vi.fn(async () => { await store.saveLog(log({ id: "a", updated_at: T(2) })); }),
    });
    const sync = createSync({ store, remote, isOnline: () => true, onStatus: () => {} });
    await sync.push();
    const ob = await store.outbox();
    expect(ob).toHaveLength(1);
    expect(ob[0].stamp).toBe(T(2));
    sync.stop();
  });

  it("pulls plan + logs, merges with pending edits and caches them", async () => {
    const store = fresh();
    await store.saveLog(log({ id: "a", updated_at: T(5), notes: "pending" }));
    const remote = fakeRemote({
      fetchAll: vi.fn(async () => ({ athleteId: "ath", plan: PLAN, logs: [
        log({ id: "a", updated_at: T(9), notes: "server" }), log({ id: "hevy_1", source: "hevy" })] })),
    });
    const sync = createSync({ store, remote, isOnline: () => true, onStatus: () => {} });
    const got = await sync.pull();
    expect(got!.logs.a.notes).toBe("pending");
    expect(got!.logs.hevy_1).toBeDefined();
    expect((await store.getPlan())!.plan_id).toBe("plan_test");
    expect(await store.getKV("athleteId")).toBe("ath");
    expect(Object.keys(await store.getLogs()).sort()).toEqual(["a", "hevy_1"]);
  });

  it("queues app feedback and sends it", async () => {
    const store = fresh(), remote = fakeRemote();
    await store.putKV("athleteId", "ath");
    await store.saveFeedback({ id: "f1", text: "bigger buttons", screen: "today", created_at: T(1) });
    const sync = createSync({ store, remote, isOnline: () => true, onStatus: () => {} });
    await sync.push();
    expect(remote.insertFeedback).toHaveBeenCalledWith([expect.objectContaining({ id: "f1", athlete_id: "ath" })]);
    expect(await store.outbox()).toHaveLength(0);
  });
});

describe("overrides sync", () => {
  const o = (d: string, at: string) => ({ planned_session_id: "w_1", new_date: d, moved_at: at, note: "", deleted: false, updated_at: at });

  it("a move is cached, queued, pushed, and pulled moves merge (pending local kept)", async () => {
    const store = fresh();
    const remote = fakeRemote({ fetchAll: vi.fn(async () => ({ athleteId: "ath", plan: PLAN, logs: [], overrides: [o("2026-12-05", T(1))] })) });
    const sync = createSync({ store, remote, isOnline: () => true, onStatus: () => {} });
    await store.saveOverride(o("2026-12-03", T(2)));
    expect((await store.getOverrides()).w_1.new_date).toBe("2026-12-03");
    const got = await sync.pull();
    expect(got!.overrides.w_1.new_date).toBe("2026-12-03"); // pending local move wins over the server copy
    await sync.push();
    expect(remote.upsertOverrides).toHaveBeenCalledWith([{ ...o("2026-12-03", T(2)), athlete_id: "ath" }]);
    expect(await store.outbox()).toHaveLength(0);
    const later = fakeRemote({ fetchAll: vi.fn(async () => ({ athleteId: "ath", plan: PLAN, logs: [], overrides: [o("2026-12-06", T(3))] })) });
    const got2 = await createSync({ store, remote: later, isOnline: () => true, onStatus: () => {} }).pull();
    expect(got2!.overrides.w_1.new_date).toBe("2026-12-06");
  });
});

describe("saved sessions (templates)", () => {
  const tpl = (over = {}) => ({ id: "t_1", kind: "strength" as const, title: "Push A", payload: { exercises: [] }, deleted: false, updated_at: T(1), ...over });

  it("a saved session is cached, queued, pushed with the athlete id and dequeued", async () => {
    const s = fresh();
    await s.putKV("athleteId", "ath");
    await s.saveTemplate(tpl());
    expect((await s.getTemplates()).t_1.title).toBe("Push A");
    expect((await s.outbox()).map((e) => e.key)).toEqual(["tp:t_1"]);
    const remote = fakeRemote();
    const sync = createSync({ store: s, remote, isOnline: () => true, onStatus: () => {} });
    await sync.push();
    expect(remote.upsertTemplates).toHaveBeenCalledWith([{ ...tpl(), athlete_id: "ath" }]);
    expect(await s.outbox()).toHaveLength(0);
  });

  it("pull merges remote saved sessions: a pending local edit is kept, else the newer wins", async () => {
    const s = fresh();
    await s.putTemplates({ t_2: tpl({ id: "t_2", title: "old", updated_at: T(1) }) });
    await s.saveTemplate(tpl({ title: "local", updated_at: T(1) }));
    const remote = fakeRemote({ fetchAll: vi.fn(async () => ({ athleteId: "ath", plan: PLAN, logs: [],
      templates: [tpl({ title: "remote", updated_at: T(5) }), tpl({ id: "t_2", title: "new", updated_at: T(5) })] })) });
    const got = await createSync({ store: s, remote, isOnline: () => true, onStatus: () => {} }).pull();
    expect([got!.templates.t_1.title, got!.templates.t_2.title]).toEqual(["local", "new"]);
  });
});

describe("saved sessions before the table exists", () => {
  it("they stay queued (uploaded later); logs behind them still go up; no busy retry", async () => {
    const s = fresh();
    await s.putKV("athleteId", "ath");
    await s.saveTemplate({ id: "t_1", kind: "strength", title: "Push A", payload: { exercises: [] }, deleted: false, updated_at: T(1) });
    await s.saveLog(log({ id: "a", updated_at: T(1) }));
    const statuses: string[] = [];
    const remote = fakeRemote({ upsertTemplates: vi.fn(async () => false) });
    const sync = createSync({ store: s, remote, isOnline: () => true, onStatus: (x) => statuses.push(x) });
    await sync.push();
    expect((await s.outbox()).map((e) => e.key)).toEqual(["tp:t_1"]);
    expect(remote.upsertLogs).toHaveBeenCalledTimes(1);
    expect(statuses.at(-1)).toBe("ok");
    await new Promise((r) => setTimeout(r, 20));
    expect(remote.upsertTemplates).toHaveBeenCalledTimes(1); // not hammered; the next edit / minute tick retries
    sync.stop();
  });
});
