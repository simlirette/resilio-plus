// Profile tab (docs/design/hyrox-ui/scores/phase-2-profile.md): the rows' texts, the edit windows' rules and the
// connection texts. Pure: no React, no I/O. A missing value reads "Add", never 0.
import type { Conn } from "../../supabase/functions/_shared/connections";
import { daysBetween, monShort, parseIso, shortDate, toIso } from "./dates";
import type { WatchCode } from "./watchcodes";

export const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Day = (typeof DAYS)[number];
export const DAY_LETTER: Record<Day, string> = { monday: "M", tuesday: "T", wednesday: "W", thursday: "T", friday: "F", saturday: "S", sunday: "S" };
export type Place = "gym" | "hyrox";
export const PLACE_LABEL: Record<Place, string> = { gym: "Normal gym", hyrox: "HYROX equipment" };

export type WeightUnit = "kg" | "lbs";
export const LB_KG = 0.45359237;

export interface ProfileRow {
  athlete_id: string;
  /** YYYY-MM-DD; the age is worked out from it every day. */
  birth_date: string | null;
  train_days: string[] | null;
  max_session_min: number | null;
  training_place: Place | null;
  injury: string;
  /** The unit the athlete types and reads body weight in (stored in kg). */
  weight_unit: WeightUnit;
  updated_at: string;
}
export interface Weight { day: string; kg: number }

export const MIN_SESSION = 30, MAX_SESSION = 180, SESSION_STEP = 15, DEFAULT_SESSION = 60;
export const INJURY_MAX = 300;

// ---------------------------------------------------------------- rows

/** Whole years on `today` (a 29 Feb birthday counts on 1 Mar in other years). */
export function ageOn(birth: string, today: string): number {
  const [by, bm, bd] = birth.split("-").map(Number), [ty, tm, td] = today.split("-").map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}
export const ageText = (birth: string | null | undefined, today: string) => (birth ? String(ageOn(birth, today)) : "Add");

/** The weight in the unit, to one decimal, without a trailing ".0" ("" when missing). */
export function weightText(kg: number | null | undefined, unit: WeightUnit): string {
  if (kg == null) return "";
  const v = Math.round((unit === "lbs" ? kg / LB_KG : kg) * 10) / 10;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}
export function weightRow(w: Weight | null, unit: WeightUnit): { date: string | null; value: string } {
  return w ? { date: shortDate(w.day), value: `${weightText(Number(w.kg), unit)} ${unit}` } : { date: null, value: "Add" };
}

export function trainingText(p: Pick<ProfileRow, "train_days" | "max_session_min"> | null): string {
  const n = p?.train_days?.length ?? 0, min = p?.max_session_min ?? null;
  const days = n ? `${n} day${n === 1 ? "" : "s"}` : null;
  if (days && min != null) return `${days}, up to ${min} min`;
  if (days) return days;
  if (min != null) return `Up to ${min} min`;
  return "Add";
}

/** "None" when empty; "Add" when there is no profile row yet. */
export function injuryText(s: string | null | undefined): string {
  if (s == null) return "Add";
  return s.trim() ? s.trim() : "None";
}

// ---------------------------------------------------------------- windows

export type Parsed<T = number> = { ok: true; value: T } | { ok: false; error: string };

/** A real calendar date that makes the athlete 13 to 100 today. */
export function parseBirthday(s: string, today: string): Parsed<string> {
  const t = s.trim();
  const real = /^\d{4}-\d{2}-\d{2}$/.test(t) && toIso(parseIso(t)) === t;
  const age = real ? ageOn(t, today) : NaN;
  return age >= 13 && age <= 100 ? { ok: true, value: t } : { ok: false, error: "Choose a birthday that makes you 13 to 100." };
}

/** Body weight typed in kg or lbs (comma or point, one decimal) → kg with 2 decimals (35-200 kg). */
export function parseWeight(s: string, unit: WeightUnit): Parsed {
  const t = s.trim().replace(",", ".");
  const n = /^\d+(\.\d+)?$/.test(t) ? Math.round(Number(t) * 10) / 10 : NaN;
  if (unit === "lbs")
    return n >= 78 && n <= 440 ? { ok: true, value: Math.round(n * LB_KG * 100) / 100 } : { ok: false, error: "Enter a weight from 78 to 440 lbs." };
  return n >= 35 && n <= 200 ? { ok: true, value: n } : { ok: false, error: "Enter a weight from 35 to 200 kg." };
}

/** Next step of 15 in `dir` (an odd value such as 100 moves to 105 or 90), kept within 30-180. */
export function stepMinutes(cur: number, dir: 1 | -1): number {
  const next = dir > 0 ? Math.floor(cur / SESSION_STEP) * SESSION_STEP + SESSION_STEP : Math.ceil(cur / SESSION_STEP) * SESSION_STEP - SESSION_STEP;
  return Math.min(MAX_SESSION, Math.max(MIN_SESSION, next));
}

/** Add or remove a day; the list stays in week order. */
export function toggleDay(days: readonly string[], d: Day): Day[] {
  const set = new Set(days);
  if (set.has(d)) set.delete(d); else set.add(d);
  return DAYS.filter((x) => set.has(x));
}

export const validateWeek = (days: readonly string[]) => (days.length ? null : "Choose at least one day.");
export const cleanInjury = (s: string) => s.trim().slice(0, INJURY_MAX);

// ---------------------------------------------------------------- goal card

const GOAL_WORDS: Record<string, string> = {
  hyrox: "HYROX", "5k": "5 km", "10k": "10 km", half_marathon: "Half marathon", marathon: "Marathon", general_fitness: "General fitness",
};
export interface GoalLike { type?: string; target_date?: string | null; name?: string | null; headline?: string | null }

/** Title: headline, else name, else the goal type in words. Sub: race date and days left, else no race. */
export function goalLines(g: GoalLike | null | undefined, today: string): { title: string; sub: string } {
  const title = g?.headline?.trim() || g?.name?.trim() || (g?.type ? GOAL_WORDS[g.type] ?? g.type : "") || "No goal yet";
  if (!g?.target_date || g.type === "general_fitness") return { title, sub: "No race chosen yet" };
  const d = parseIso(g.target_date), left = daysBetween(today, g.target_date);
  const date = `${d.getDate()} ${monShort(d)} ${d.getFullYear()}`;
  const when = left <= 0 ? "today" : `${left} day${left === 1 ? "" : "s"} left`;
  return { title, sub: left < 0 ? date : `${date} · ${when}` };
}

// ---------------------------------------------------------------- connections

const pad = (n: number) => String(n).padStart(2, "0");
/** ["Today" | "Yesterday" | "20 Dec", "07:02"] in local time. */
function dayAndTime(iso: string, now: Date): [string, string] {
  const d = new Date(iso), day = toIso(d), today = toIso(now);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const gap = daysBetween(day, today);
  return [gap === 0 ? "Today" : gap === 1 ? "Yesterday" : shortDate(day), hm];
}

export interface RowStatus { ok: boolean; text: string }

export function polarRow(c: Conn | null, now: Date): RowStatus {
  if (!c) return { ok: false, text: "—" };
  if (c.state === "connected" && c.last_success_at) return { ok: true, text: dayAndTime(c.last_success_at, now).join(", ") };
  if (c.state === "connected") return { ok: true, text: "Connected" };
  return { ok: false, text: c.state === "problem" ? "Problem" : "Not connected" };
}

export function stravaRow(c: Conn | null): RowStatus {
  if (!c) return { ok: false, text: "—" };
  return c.state === "connected" ? { ok: true, text: "Connected" } : { ok: false, text: c.state === "problem" ? "Problem" : "Not connected" };
}

/** Connected = a code that is not revoked has been used by the watch. */
export function watchRow(codes: readonly WatchCode[] | null): RowStatus {
  if (!codes) return { ok: false, text: "—" };
  return codes.some((c) => !c.revoked_at && c.last_used_at) ? { ok: true, text: "Connected" } : { ok: false, text: "No code yet" };
}

const STATUS: Record<Conn["state"], string> = { connected: "Connected", problem: "Problem", none: "Not connected" };

export function polarWindow(c: Conn, now: Date): { status: string; line: string } {
  const status = STATUS[c.state];
  if (c.state === "none") return { status, line: "Polar isn't connected yet." };
  if (!c.last_success_at) return { status, line: "Polar hasn't sent any data yet." };
  if (c.state === "connected") {
    const [day, hm] = dayAndTime(c.last_success_at, now);
    return { status, line: `Last update ${day === "Today" || day === "Yesterday" ? day.toLowerCase() : day} at ${hm}.` };
  }
  const h = Math.floor((now.getTime() - Date.parse(c.last_success_at)) / 3600e3), d = Math.floor(h / 24);
  const ago = h < 1 ? "less than an hour" : h < 24 ? `${h} hour${h === 1 ? "" : "s"}` : `${d} day${d === 1 ? "" : "s"}`;
  return { status, line: `Polar stopped sending data ${ago} ago.` };
}

export function garminRow(c: Conn | null): RowStatus {
  if (!c) return { ok: false, text: "—" };
  return c.state === "connected" ? { ok: true, text: "Connected" } : { ok: false, text: c.state === "problem" ? "Problem" : "Not connected" };
}

/** The Garmin window: status, line, and whether it asks for a key (not connected, or the key has expired). */
export function garminWindow(c: Conn): { status: string; line: string; askKey: boolean } {
  const status = STATUS[c.state];
  if (c.state === "connected") return { status, line: "Garmin sends your VO2max every morning. Your runs still come from Strava.", askKey: false };
  if (c.state === "problem") return { status, line: "Your Garmin key has expired. Create a new one.", askKey: true };
  return { status, line: "Garmin gives your VO2max to the Fitness score. Your runs still come from Strava.", askKey: true };
}

export function stravaWindow(c: Conn): { status: string; line: string } {
  return { status: STATUS[c.state], line: c.state === "none" ? "Strava isn't connected yet." : "Your finished runs come from Strava." };
}

/** Polar and Strava sign-in from the app (phase 4, part C). */
export type SigninProvider = "polar" | "strava";
const PNAME: Record<SigninProvider, string> = { polar: "Polar", strava: "Strava" };
const KEEPS: Record<SigninProvider, { note: string; confirm: string }> = {
  polar: { note: "Disconnecting keeps the nights already saved.",
    confirm: "Disconnect Polar? Your saved nights stay. Sleep and Recovery wait until you sign in again." },
  strava: { note: "Disconnecting keeps the runs already saved.",
    confirm: "Disconnect Strava? Your saved runs stay. Your coach can't read new runs until you sign in again." },
};

/** The window's buttons: CONNECT when there is no token; SIGN IN AGAIN and a disconnect that asks once otherwise. */
export function signinActions(p: SigninProvider, c: Conn): { button: string; note: string | null; confirm: string | null; keep: string | null } {
  if (c.state === "none") return { button: `CONNECT ${PNAME[p].toUpperCase()}`, note: null, confirm: null, keep: null };
  return { button: "SIGN IN AGAIN", ...KEEPS[p], keep: `KEEP ${PNAME[p].toUpperCase()}` };
}

/** The page the phone comes back to after the provider (`?signin=<provider>&result=<code>`); null = no sign-in. */
export function signinPage(search: string): { title: string; line: string } | null {
  const q = new URLSearchParams(search);
  const p = q.get("signin");
  if (p === null) return null;
  const name = p === "polar" || p === "strava" ? PNAME[p] : null;
  const failed = { title: name ? `Could not connect ${name}.` : "Could not finish the sign-in.", line: "Nothing changed. Try again from the app." };
  if (!name) return failed;
  switch (q.get("result")) {
    case "ok": return { title: `${name} is connected.`, line: "You can go back to the app." };
    case "scope": return { title: "Strava needs access to your activities.", line: "Nothing was saved. Sign in again from the app and leave every box ticked." };
    case "cancelled": return { title: "Sign-in cancelled.", line: "Nothing changed. You can go back to the app." };
    case "expired": return { title: "This sign-in link has expired.", line: "Start again from the app." };
    default: return failed;
  }
}
