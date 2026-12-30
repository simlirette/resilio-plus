// Garmin in the app (docs/design/hyrox-ui/scores/phase-4-connections.md, part B): connect tests the key first and
// stores it only when the test passes; the morning sync fetches VO2max; a key or a token never leaves the function.
import { describe, expect, it } from "vitest";
import {
  GARMIN_MSG, TOKEN_PATH, garminConnect, garminDisconnect, garminSync, vo2Days, type GarminKeyRow, type GarminStore,
} from "../../supabase/functions/_shared/garmin";

const KEY = "aaaa.bbbb.cccc.dddd.eeee_KEY";
const TOKEN = "fake-token-header.fake-token-payload.fake-token-signature";
const NOW = new Date("2026-12-30T06:00:00Z");
const day = (d: string, v: number) => ({ generic: { calendarDate: d, vo2MaxPreciseValue: v + 0.2, vo2MaxValue: v }, cycling: null });

type Call = { url: string; auth: string | null; method: string };
function garmin(o: { token?: number; data?: number; days?: unknown[][]; down?: boolean } = {}) {
  const calls: Call[] = [];
  const pages = [...(o.days ?? [])];
  const fetch = async (url: string, init?: { method?: string; headers?: Record<string, string> }) => {
    calls.push({ url, auth: init?.headers?.Authorization ?? null, method: init?.method ?? "GET" });
    if (o.down) throw new TypeError("network");
    if (url.endsWith(TOKEN_PATH)) {
      const s = o.token ?? 200;
      return new Response(s === 200 ? TOKEN : JSON.stringify({ error: "Authentication missing" }), { status: s });
    }
    const s = o.data ?? 200;
    return new Response(s === 200 ? JSON.stringify(pages.shift() ?? []) : "error", { status: s });
  };
  return { fetch, calls };
}

function store(initial: GarminKeyRow | null = null) {
  const s = {
    row: initial as GarminKeyRow | null,
    vo2: [] as { day: string; vo2max: number }[],
    async getKey() { return s.row; },
    async saveKey(secret: string, now: string) { s.row = { secret, last_ok_at: now, last_error_kind: null }; },
    async markOk(now: string) { if (s.row) s.row = { ...s.row, last_ok_at: now, last_error_kind: null }; },
    async markError(kind: string) { if (s.row) s.row = { ...s.row, last_error_kind: kind }; },
    async deleteKey() { s.row = null; },
    async upsertVo2(rows: { day: string; vo2max: number }[]) { s.vo2.push(...rows); },
  };
  return s satisfies GarminStore & { row: GarminKeyRow | null; vo2: unknown[] };
}

describe("reading Garmin's answer", () => {
  it("one VO2max per day, the rounded value; days without one are skipped", () => {
    expect(vo2Days([day("2026-12-25", 46), { generic: { calendarDate: "2026-12-26" } }, day("2026-12-21", 45)])).toEqual([
      { day: "2026-12-21", vo2max: 45 }, { day: "2026-12-25", vo2max: 46 },
    ]);
    expect(vo2Days(null)).toEqual([]);
    expect(vo2Days({ unexpected: true })).toEqual([]);
  });
});

describe("connect: test the key first, store it only when it works", () => {
  it("good key: stored, 90 days of VO2max saved, the answer holds no key or token", async () => {
    const g = garmin({ days: [[day("2026-10-05", 46)], [], [day("2026-12-25", 46)]] });
    const st = store();
    const r = await garminConnect({ key: `  ${KEY}\n` }, { fetch: g.fetch, store: st, now: () => NOW });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ garmin: { state: "connected", last_success_at: NOW.toISOString() } });
    expect(st.row?.secret).toBe(KEY);
    expect(st.vo2).toEqual([{ day: "2026-10-05", vo2max: 46 }, { day: "2026-12-25", vo2max: 46 }]);
    expect(g.calls[0]).toEqual({ url: `https://personal.connectapi.garmin.com${TOKEN_PATH}`, auth: `ApiKey ${KEY}`, method: "POST" });
    expect(g.calls.slice(1).map((c) => c.url.split("/daily/")[1])).toEqual(
      ["2026-10-02/2026-10-31", "2026-11-01/2026-11-30", "2026-12-01/2026-12-30"]);
    expect(g.calls.slice(1).every((c) => c.auth === `Bearer ${TOKEN}`)).toBe(true);
    expect(JSON.stringify(r.body)).not.toContain(KEY);
    expect(JSON.stringify(r.body)).not.toContain(TOKEN);
  });

  it("bad key: nothing stored, the handoff's words", async () => {
    const st = store();
    const r = await garminConnect({ key: KEY }, { fetch: garmin({ token: 400 }).fetch, store: st, now: () => NOW });
    expect(r).toEqual({ status: 400, body: { error: "bad_key", message: "This key doesn't work. Create a new one and try again." } });
    expect(st.row).toBeNull();
    expect(st.vo2).toEqual([]);
  });

  it("Garmin not answering: nothing stored", async () => {
    const st = store();
    const r = await garminConnect({ key: KEY }, { fetch: garmin({ down: true }).fetch, store: st, now: () => NOW });
    expect(r).toEqual({ status: 502, body: { error: "no_answer", message: "Garmin didn't answer. Try again later." } });
    expect(st.row).toBeNull();
  });

  it("a key that works but no VO2max: still connected (Garmin may add it later)", async () => {
    const st = store();
    const r = await garminConnect({ key: KEY }, { fetch: garmin({ days: [[], [], []] }).fetch, store: st, now: () => NOW });
    expect(r.status).toBe(200);
    expect(st.row?.secret).toBe(KEY);
    expect(st.vo2).toEqual([]);
  });

  it("an empty or absurd key is refused before calling Garmin", async () => {
    for (const key of ["", "   ", 42, "x".repeat(5000), null]) {
      const g = garmin();
      const r = await garminConnect({ key }, { fetch: g.fetch, store: store(), now: () => NOW });
      expect(r.status).toBe(400);
      expect(g.calls).toEqual([]);
    }
  });
});

describe("morning sync", () => {
  it("fetches the last 14 days, saves them and marks the key fine", async () => {
    const st = store({ secret: KEY, last_ok_at: "2026-12-29T06:00:00Z", last_error_kind: "no_answer" });
    const g = garmin({ days: [[day("2026-12-25", 46)]] });
    const r = await garminSync({ fetch: g.fetch, store: st, now: () => NOW });
    expect(r).toEqual({ ok: true, days: 1 });
    expect(g.calls[1].url.split("/daily/")[1]).toBe("2026-12-17/2026-12-30");
    expect(st.vo2).toEqual([{ day: "2026-12-25", vo2max: 46 }]);
    expect(st.row).toMatchObject({ last_ok_at: NOW.toISOString(), last_error_kind: null });
  });

  it("a key Garmin now refuses becomes expired, kept until the athlete replaces it", async () => {
    const st = store({ secret: KEY, last_ok_at: "2026-12-29T06:00:00Z", last_error_kind: null });
    const r = await garminSync({ fetch: garmin({ token: 401 }).fetch, store: st, now: () => NOW });
    expect(r).toEqual({ ok: false, kind: "expired" });
    expect(st.row).toMatchObject({ secret: KEY, last_error_kind: "expired", last_ok_at: "2026-12-29T06:00:00Z" });
  });

  it("Garmin not answering is only noted; no key: nothing to do", async () => {
    const st = store({ secret: KEY, last_ok_at: null, last_error_kind: null });
    expect(await garminSync({ fetch: garmin({ data: 503 }).fetch, store: st, now: () => NOW })).toEqual({ ok: false, kind: "no_answer" });
    expect(st.row?.last_error_kind).toBe("no_answer");
    expect(await garminSync({ fetch: garmin().fetch, store: store(), now: () => NOW })).toEqual({ ok: true, days: 0, skipped: true });
  });
});

describe("disconnect", () => {
  it("deletes the key; saved VO2max values stay", async () => {
    const st = store({ secret: KEY, last_ok_at: null, last_error_kind: null });
    st.vo2.push({ day: "2026-12-25", vo2max: 46 });
    expect(await garminDisconnect(st)).toEqual({ status: 200, body: { garmin: { state: "none", last_success_at: null } } });
    expect(st.row).toBeNull();
    expect(st.vo2).toHaveLength(1);
  });
});

describe("messages", () => {
  it("are the handoff's", () => {
    expect(GARMIN_MSG.expired).toBe("Your Garmin key has expired. Create a new one.");
  });
});
