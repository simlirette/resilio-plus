import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { log } from "../lib/fixtures";
import type { SessionLog } from "../lib/types";
import { LoggedSession } from "./LoggedSession";

vi.mock("../state/AppState", () => ({ useApp: () => ({ save: () => undefined }) }));
const text = (payload: object, over: Partial<SessionLog> = {}) => renderToStaticMarkup(createElement(LoggedSession, {
  l: log({ id: "w", date: "2026-12-30", kind: "hyrox", status: "done", source: "watch", rpe: 7, title: "Gym", payload: payload as never, ...over }),
  from: "Log", onBack: () => undefined, onEdit: () => undefined,
}));
const run = { i: 0, k: "run", n: "Run", s: 280 }, rox = { i: 1, k: "rox", n: "", s: 30 };

describe("a watch session on the iPhone", () => {
  it("shows the effort to correct, the test switch and why its times do not count", () => {
    const h = text({ steps: [run] });
    expect(h).toMatch(/aria-pressed="true" aria-label="RPE 7/);
    expect(h).toMatch(/aria-pressed="false"[^>]*><span class="trk">.*App test, don(&#x27;|')t count/);
    expect(h).toContain("they include walking");
  });
  it("names a Roxzone step and says when the times count", () => {
    const h = text({ steps: [run, rox] });
    expect(h).toContain(">Roxzone<");
    expect(h).toContain("Load and station times count.");
    expect(text({ steps: [run, rox], mark: "test" })).toContain("Not counted: no load, no station times");
  });
  it("a phone session keeps its own EDIT and has no switch", () => {
    const h = text({ items: [] }, { source: "app" });
    expect(h).toContain("EDIT");
    expect(h).not.toContain("App test");
  });
});
