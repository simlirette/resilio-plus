import { describe, expect, it } from "vitest";
import { addExercise, startPlanned, updateSet } from "./logs";
import { fromTemplate, logToTemplate, mergeTemplates, newTemplate, templateAsLog, templateList, usableTemplates } from "./templates";

const T = "2026-12-01T08:00:00.000Z";
const T2 = "2026-12-01T09:00:00.000Z";

describe("saved sessions", () => {
  it("newTemplate trims the name and starts empty", () => {
    expect(newTemplate("t_1", "strength", " Push A ", T)).toEqual({
      id: "t_1", kind: "strength", title: "Push A", payload: { exercises: [] }, deleted: false, updated_at: T });
    expect(newTemplate("t_2", "hyrox", "", T)).toMatchObject({ title: "HYROX session", payload: { items: [] } });
  });

  it("edited through the planning screen: as a planned log and back", () => {
    const t = newTemplate("t_1", "strength", "Push A", T);
    const l = templateAsLog(t, "2026-12-01");
    expect(l).toMatchObject({ id: "t_1", status: "planned", planned_session_id: null, kind: "strength", title: "Push A", date: "2026-12-01", started_at: null });
    const edited = updateSet(addExercise(l, "Goblet Squat", {}, T2), 0, 0, { weight_kg: 24, reps: 10 }, T2);
    const back = logToTemplate(t, edited, T2);
    expect(back).toMatchObject({ id: "t_1", title: "Push A", deleted: false, updated_at: T2 });
    expect(back.payload.exercises![0].sets[0]).toMatchObject({ weight_kg: 24, reps: 10 });
    expect(logToTemplate(t, { ...edited, deleted: true }, T2).deleted).toBe(true);
  });

  it("fromTemplate makes a planned copy; editing the copy leaves the saved session as it was", () => {
    const l0 = templateAsLog(newTemplate("t_1", "strength", "Push A", T), "2026-12-01");
    const t = logToTemplate(newTemplate("t_1", "strength", "Push A", T), updateSet(addExercise(l0, "Goblet Squat", {}, T), 0, 0, { weight_kg: 24 }, T), T);
    const c = fromTemplate(t, "2026-12-03", "x_c", T2);
    expect(c).toMatchObject({ id: "x_c", date: "2026-12-03", status: "planned", title: "Push A", kind: "strength", planned_session_id: null, started_at: null });
    c.payload.exercises![0].sets[0].weight_kg = 99;
    expect(t.payload.exercises![0].sets[0].weight_kg).toBe(24);
    const live = startPlanned(fromTemplate(t, "2026-12-01", "x_l", T2), T2, "2026-12-01");
    expect(live.payload.exercises![0].sets[0]).toMatchObject({ weight_kg: null, ph: { weight_kg: 24 } });
  });

  it("templateList: not deleted, of a kind, by title", () => {
    const m = {
      a: newTemplate("a", "strength", "Pull", T), b: newTemplate("b", "strength", "Legs", T),
      c: newTemplate("c", "hyrox", "Sim", T), d: { ...newTemplate("d", "strength", "Old", T), deleted: true },
    };
    expect(templateList(m, "strength").map((t) => t.title)).toEqual(["Legs", "Pull"]);
    expect(templateList(m).map((t) => t.id)).toEqual(["b", "a", "c"]);
  });

  it("mergeTemplates: pending local kept, else newer wins", () => {
    const a = newTemplate("a", "strength", "local", T);
    const r = { ...a, title: "remote", updated_at: T2 };
    expect(mergeTemplates({ a }, [r], new Set(["a"])).a.title).toBe("local");
    expect(mergeTemplates({ a }, [r], new Set()).a.title).toBe("remote");
    expect(mergeTemplates({ a: r }, [a], new Set()).a.title).toBe("remote");
  });
});

describe("start from a saved session", () => {
  it("usableTemplates: only ones with exercises / stations, of the kind, not deleted", () => {
    const full = logToTemplate(newTemplate("a", "strength", "Push A", T), addExercise(templateAsLog(newTemplate("a", "strength", "Push A", T), "2026-12-01"), "Row", {}, T), T);
    const m = { a: full, b: newTemplate("b", "strength", "Empty one", T), c: { ...full, id: "c", deleted: true } };
    expect(usableTemplates(m, "strength").map((t) => t.id)).toEqual(["a"]);
    expect(usableTemplates(m, "hyrox")).toEqual([]);
  });
});
