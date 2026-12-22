import { describe, expect, it } from "vitest";
import { normName } from "./bank";
import { log } from "./fixtures";
import { buildLastIndex, historyList, lastText, logSummary } from "./history";
import type { HyroxItem, LogMap, LogSet } from "./types";

const set = (o: Partial<LogSet>): LogSet => ({ type: "normal", weight_kg: null, reps: null, duration_seconds: null, distance_meters: null, done: true, ...o });
const item = (o: Partial<HyroxItem>): HyroxItem => ({
  round: 1, segment_index: 0, segment_type: "station", station: "x", label: "X", target_text: "", notes: "", rest_seconds: 0,
  ph: { weight_kg: null, reps: null, distance_meters: null }, weight_kg: null, reps: null, distance_meters: null,
  duration_seconds: null, done: false, ...o,
});

const hevy = log({
  id: "hevy_1", source: "hevy", date: "2026-11-28", title: "Push", started_at: "2026-11-28T12:05:40Z",
  payload: { exercises: [{ template_id: "INCLINE", title: "Incline Bench Press (Dumbbell)", sets: [
    set({ type: "warmup", weight_kg: 15, reps: 10 }), set({ weight_kg: 30, reps: 9 }), set({ weight_kg: 32.5, reps: 6 })] }] },
});
const olderApp = log({
  id: "log_s_0", date: "2026-11-20", payload: { exercises: [
    { template_id: "INCLINE", title: "Incline Bench Press (Dumbbell)", sets: [set({ weight_kg: 28, reps: 10 })] },
    { template_id: "PLANK", title: "Plank", sets: [set({ duration_seconds: 60 }), set({ duration_seconds: 45, done: false })] },
  ] },
});

describe("last-time index", () => {
  it("keeps the newest done working sets per template, Hevy or app", () => {
    const idx = buildLastIndex({ hevy_1: hevy, log_s_0: olderApp });
    expect(idx.INCLINE.date).toBe("2026-11-28");
    expect(idx.INCLINE.sets.map((s) => s.weight_kg)).toEqual([30, 32.5]);
    expect(idx.PLANK.sets).toHaveLength(1);
    expect(lastText(idx.INCLINE)).toBe("Last (28 Nov): 30×9, 32.5×6");
    expect(lastText(idx.PLANK)).toBe("Last (20 Nov): 1:00");
    expect(lastText(undefined)).toBe("No history");
  });

  it("ignores in-progress, deleted and excluded logs", () => {
    const newer = log({ ...olderApp, id: "log_s_9", date: "2026-11-29", status: "in_progress" });
    const del = log({ ...olderApp, id: "log_s_8", date: "2026-11-29", deleted: true });
    const cur = log({ ...olderApp, id: "log_s_7", date: "2026-11-30" });
    const idx = buildLastIndex({ hevy_1: hevy, a: newer, b: del, c: cur }, "log_s_7");
    expect(idx.INCLINE.date).toBe("2026-11-28");
    expect(idx.PLANK).toBeUndefined();
  });

  it("rounds Hevy's lb-converted weights to 0.5 kg", () => {
    expect(lastText({ date: "2026-04-04", title: "Cable Crunch", sets: [set({ weight_kg: 77.11079460405875, reps: 12 })] }))
      .toBe("Last (4 Apr): 77×12");
  });
});

describe("history list", () => {
  it("sorts newest first and summarises by kind", () => {
    const run = log({ id: "log_w_1", kind: "run", date: "2026-12-01", title: "Easy run", payload: { distance_km: 3.6, duration_seconds: 1410 }, rpe: 3 });
    const hx = log({ id: "log_h_1", kind: "hyrox", date: "2026-12-02", payload: { items: [
      item({ duration_seconds: 30, done: true }), item({ segment_index: 1, segment_type: "run", label: "Run" }),
    ] } });
    const gone = log({ id: "gone", deleted: true, date: "2026-12-05" });
    const list = historyList({ hevy_1: hevy, log_w_1: run, log_h_1: hx, gone });
    expect(list.map((l) => l.id)).toEqual(["log_h_1", "log_w_1", "hevy_1"]);
    expect(logSummary(hevy)).toBe("2 sets · 465 kg moved");
    expect(logSummary(run)).toBe("3.6 km · 23:30");
    expect(logSummary(hx)).toBe("1/2 stations");
  });
});

const doneLog = (id: string, date: string, title: string, template_id: string | null) =>
  log({
    id, date, started_at: `${date}T10:00:00Z`, title: "Lift", updated_at: `${date}T11:00:00Z`,
    payload: { exercises: [{ template_id, title, sets: [set({ weight_kg: 16, reps: 10 })] }] },
  });

describe("buildLastIndex with the bank's names", () => {
  it("a past custom name the bank knows is indexed under the bank id", () => {
    const logs: LogMap = { a: doneLog("a", "2026-12-01", "devil press", null), b: doneLog("b", "2026-12-02", "Couch stretch", null) };
    const idx = buildLastIndex(logs, undefined, { [normName("Devil Press")]: "b_devil-press" });
    expect(Object.keys(idx)).toEqual(["b_devil-press"]);
    expect(idx["b_devil-press"].title).toBe("devil press");
  });
  it("without the index nothing changes", () => {
    expect(buildLastIndex({ a: doneLog("a", "2026-12-01", "devil press", null) })).toEqual({});
  });
});
