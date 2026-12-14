// Wellness screens' rules (docs/design/hyrox-ui/wellness/wellness-handoff/README.md). Pure: no React, no I/O.
// Missing stays missing: a field with no value is null here and "—" on screen, never 0.
import { normalOf, type DayRow, type FlatDay, type Normal, type Source, type StateRow } from "../../supabase/functions/_shared/wellness";
import { addDays, daysBetween, parseIso, shortDate, toIso } from "./dates";

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = (n: number) => String(n).padStart(2, "0");
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export const STALE_MS = 36 * 3600e3;
export const RECHARGE_LABEL: Record<number, string> = { 1: "Very poor", 2: "Poor", 3: "Compromised", 4: "OK", 5: "Good", 6: "Very good" };
export const FIELD_LABEL: Record<string, string> = {
  hrv: "HRV", avgSleepingHR: "Sleeping HR", restingHR: "Resting HR", sleepSecs: "Sleep", lightSecs: "Light sleep",
  deepSecs: "Deep sleep", remSecs: "REM sleep", interruptionSecs: "Woken", sleepScore: "Sleep score", breathingRate: "Breathing",
  ansCharge: "ANS charge", rechargeStatus: "Nightly Recharge", steps: "Steps", activeKcal: "Active kcal", vo2max: "VO2max",
};
export const UNIT: Record<string, string> = {
  hrv: "ms", avgSleepingHR: "bpm", restingHR: "bpm", breathingRate: "/min", vo2max: "ml/kg/min", steps: "steps", activeKcal: "kcal",
};
const GARMIN_FIELDS = new Set(["vo2max"]);
/** Intervals.icu merges devices without saying which. Resting HR is Garmin's until Polar's sleeping HR replaces it there. */
const DEVICE_UNKNOWN = new Set(["restingHR", "steps", "activeKcal"]);

// ---------------------------------------------------------------- format

export function fmtDur(secs: number | null | undefined): string {
  if (!isNum(secs)) return "—";
  const m = Math.round(secs / 60), h = Math.floor(m / 60);
  return h ? `${h}h ${pad(m % 60)}m` : `${m}m`;
}
/** "7h 04" (Today card); under an hour stays "18m". */
export const fmtDurShort = (secs: number | null | undefined) => fmtDur(secs).replace(/^(\d+h \d\d)m$/, "$1");

/** "+3.1" / "−7" (U+2212) / "0". */
export function signed(n: number, dp: number): string {
  const s = Math.abs(n).toFixed(dp);
  if (Number(s) === 0) return (0).toFixed(dp);
  return `${n > 0 ? "+" : "−"}${s}`;
}

export function deltaText(delta: number, unit: string): string {
  const r = Math.round(Math.abs(delta));
  if (Math.abs(delta) < 1) return "At your normal";
  return `${r} ${unit} ${delta > 0 ? "above" : "below"} your normal`;
}

/** "07:02" when `iso` is on `today` (local), "Wed 07:02" in the last week, else "9 Dec 07:02"; "never" when null. */
export function timeLabel(iso: string | null | undefined, today: string): string {
  if (!iso) return "never";
  const d = new Date(iso), hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const on = toIso(d);
  return on === today ? hm : `${daysBetween(on, today) < 7 ? DOW[d.getDay()] : shortDate(on)} ${hm}`;
}

/** "Tue 8 → Wed 9" for the night ending on `day`. */
export function nightLabel(day: string): string {
  const a = parseIso(addDays(day, -1)), b = parseIso(day);
  return `${DOW[a.getDay()]} ${a.getDate()} → ${DOW[b.getDay()]} ${b.getDate()}`;
}
/** "WED 9" */
export const dayShortUpper = (day: string) => `${DOW[parseIso(day).getDay()].toUpperCase()} ${parseIso(day).getDate()}`;
export const weekdayLetter = (day: string) => DOW[parseIso(day).getDay()][0];

// ---------------------------------------------------------------- data shape

export const byDay = (rows: readonly DayRow[]) => new Map(rows.map((r) => [r.day, r]));
export const flat = (rows: readonly DayRow[]): FlatDay[] => rows.map((r) => ({ ...r.vals, day: r.day }));
export function val(idx: Map<string, DayRow>, day: string, field: string): number | null {
  const v = idx.get(day)?.vals[field];
  return isNum(v) ? v : null;
}

// ---------------------------------------------------------------- rings and labels

/** Normal sits at 80% of the ring. Null (track only) without a value or a normal. */
export function ringFraction(v: number | null | undefined, normal: number | null | undefined): number | null {
  if (!isNum(v) || !isNum(normal) || normal <= 0) return null;
  return Math.min(1, Math.max(0, v / (1.25 * normal)));
}

/** Device tag for a value. Intervals.icu sleep/HRV history is Polar Loop data (slice 1); its resting HR and steps have no known device. */
export function sourceLabel(field: string, source: Source | undefined): string | null {
  if (!source) return null;
  if (source === "polar") return "POLAR";
  if (GARMIN_FIELDS.has(field)) return "GARMIN";
  return DEVICE_UNKNOWN.has(field) ? "VIA INTERVALS" : "POLAR · VIA INTERVALS";
}
const deviceName = (field: string, source: Source) =>
  source === "polar" ? "Polar" : GARMIN_FIELDS.has(field) ? "Garmin" : "Intervals.icu";
const prettyReason = (r: string) => r.replace(/(\d)-(\d|−)/g, "$1–$2");
const fmtValue = (v: unknown) => (typeof v === "number" ? String(v) : String(v ?? "?"));

/** "Intervals.icu sent 123 bpm. Ignored: outside 30–100." for the field's latest rejection that day. */
export function tileRejection(field: string, row: DayRow | undefined): string | null {
  const list = row?.rejected?.[field];
  if (!list?.length) return null;
  const r = list[list.length - 1];
  const unit = UNIT[field] ? ` ${UNIT[field]}` : "";
  return `${deviceName(field, r.source)} sent ${fmtValue(r.value)}${unit}. Ignored: ${prettyReason(r.reason)}.`;
}

/** Sources block: one line per rejected value. */
export function rejectionLines(row: DayRow | undefined): string[] {
  if (!row?.rejected) return [];
  return Object.entries(row.rejected).flatMap(([field, list]) =>
    list.map((r) => `${FIELD_LABEL[field] ?? field} ${fmtValue(r.value)} from ${deviceName(field, r.source)} ignored: ${prettyReason(r.reason)}`));
}

// ---------------------------------------------------------------- footers

/** "Normal 58 · 2 below" / "Normal 14.3 · steady" / "Normal 14.3" / "Normal after 7 nights". */
export function normalFooter(n: Normal, dp: number): string {
  if (n.state === "building") return `Normal after ${n.need} nights`;
  const base = `Normal ${n.median.toFixed(dp)}`;
  if (n.delta === null) return base;
  if (Math.abs(n.delta) < 1) return `${base} · steady`;
  return `${base} · ${Number(Math.abs(n.delta).toFixed(dp))} ${n.delta > 0 ? "above" : "below"}`;
}

/** "Garmin estimate · +1 in 4 wk": vs the last value on or before 28 days earlier (up to 7 days before that). */
export function vo2Footer(idx: Map<string, DayRow>, day: string): string {
  const now = val(idx, day, "vo2max");
  let then: number | null = null;
  for (let i = 28; i <= 35 && then === null; i++) then = val(idx, addDays(day, -i), "vo2max");
  if (now === null || then === null) return "Garmin estimate";
  const d = Math.round(now - then);
  return `Garmin estimate · ${d === 0 ? "no change" : signed(d, 0)} in 4 wk`;
}

// ---------------------------------------------------------------- series

/** `n` values ending on `end`, null where missing. */
export function sparkPoints(idx: Map<string, DayRow>, field: string, end: string, n = 7): (number | null)[] {
  return Array.from({ length: n }, (_, i) => val(idx, addDays(end, i - n + 1), field));
}

/** SVG path over w×h; the line breaks at a gap; flat series sit mid-height. */
export function sparkPath(points: (number | null)[], w: number, h: number): string {
  const vs = points.filter(isNum);
  if (!vs.length) return "";
  const lo = Math.min(...vs), hi = Math.max(...vs);
  const step = points.length > 1 ? w / (points.length - 1) : 0;
  const y = (v: number) => (hi === lo ? h / 2 : h - ((v - lo) / (hi - lo)) * h);
  const r = (n: number) => String(Math.round(n * 100) / 100);
  let out = "", pen = false;
  points.forEach((v, i) => {
    if (!isNum(v)) { pen = false; return; }
    out += `${pen ? "L" : "M"}${r(i * step)} ${r(y(v))}`;
    pen = true;
  });
  return out;
}

export function hrvBars(idx: Map<string, DayRow>, end: string, n: number): { day: string; hrv: number | null }[] {
  return Array.from({ length: n }, (_, i) => { const day = addDays(end, i - n + 1); return { day, hrv: val(idx, day, "hrv") }; });
}

/** Chart y-range: floor(min − 5) … ceil(max + 5) of the values and the normal. */
export function yRange(values: number[], normal: number | null): [number, number] {
  const all = normal === null ? values : [...values, normal];
  if (!all.length) return [0, 100];
  return [Math.floor(Math.min(...all) - 5), Math.ceil(Math.max(...all) + 5)];
}

/** First day whose `field` came straight from Polar (for the "history via Intervals.icu" note). */
export function firstDirect(rows: readonly DayRow[], field: string): string | null {
  return rows.find((r) => r.src[field] === "polar")?.day ?? null;
}

// ---------------------------------------------------------------- edge states

export interface SourceHealth { source: Source; ok: boolean; reason: "error" | "stale" | null; reconnect: boolean; lastSuccess: string | null }

const RECONNECT_RE = /reconnect|token rejected|isn't connected|not set up/i;

/** Failing = an error on the last attempt, or no success for more than 36 h. The raw error is never shown. */
export function sourceHealth(s: StateRow, now: Date): SourceHealth {
  const err = !!s.last_error;
  const age = s.last_success_at ? now.getTime() - Date.parse(s.last_success_at) : Infinity;
  const stale = age > STALE_MS;
  return { source: s.source, ok: !err && !stale, reason: err ? "error" : stale ? "stale" : null,
    reconnect: err && RECONNECT_RE.test(s.last_error ?? ""), lastSuccess: s.last_success_at };
}

export interface PageState { lastNightMissing: boolean; building: boolean; failing: SourceHealth[]; nothingSynced: boolean }

export function pageState(rows: readonly DayRow[], states: readonly StateRow[], today: string, now: Date): PageState {
  const t = rows.find((r) => r.day === today)?.vals ?? {};
  const polarFailed = !!states.find((s) => s.source === "polar")?.last_error;
  return {
    lastNightMissing: !isNum(t.hrv) && !isNum(t.sleepSecs) && !polarFailed,
    building: normalOf(flat(rows), "hrv", today).state === "building",
    failing: states.map((s) => sourceHealth(s, now)).filter((h) => !h.ok),
    nothingSynced: rows.length === 0 && !states.some((s) => s.last_success_at),
  };
}

/** Latest success across sources (header "Updated HH:MM"). */
export const lastUpdate = (states: readonly StateRow[]) =>
  states.map((s) => s.last_success_at).filter((s): s is string => !!s).sort().at(-1) ?? null;
