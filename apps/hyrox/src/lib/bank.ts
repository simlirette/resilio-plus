// src/lib/bank.ts
// Exercise bank (Supabase `exercise_bank`, filled by the coach): names, search and picks for the exercise picker.
// normName must give the same keys as the coach's norm_name (resilio/core/lifting/bank.py).
import type { LastIndex } from "./types";

export type BankKind = "strength" | "cardio" | "warmup" | "mobility";

export interface BankRow {
  id: string;
  name: string;
  aliases: string[];
  primary_muscle: string | null;
  other_muscles: string[];
  equipment: string[];
  kind: BankKind;
}

/** What the picker hands back: a bank / history exercise (id) or a custom name (null id). */
export interface ExercisePick { title: string; template_id: string | null }

export function normName(s: string): string {
  let t = s.toLowerCase().replace(/&/g, " and ").replace(/[‘’]/g, "'");
  t = t.replace(/dead\s*lifts?/g, "deadlift");
  t = t.replace(/\b(push|pull|sit|step|chin)[\s-]*ups?\b/g, "$1 up");
  t = t.replace(/[^a-z0-9]+/g, " ");
  return t.split(" ").filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)).join(" ");
}

/** normalised name or alias -> bank id (first wins, like the coach). */
export function nameIndex(bank: BankRow[]): Record<string, string> {
  const idx: Record<string, string> = Object.create(null); // no inherited keys ("constructor")
  for (const r of bank) for (const n of [r.name, ...r.aliases]) idx[normName(n)] ??= r.id;
  return idx;
}

const MUSCLE: Record<string, string> = {
  quadriceps: "quads", upper_back: "upper back", lower_back: "lower back", full_body: "full body",
};
const human = (m: string) => MUSCLE[m] ?? m.replace(/_/g, " ");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function muscleText(r: BankRow): string {
  if (r.kind !== "strength") return r.kind === "warmup" ? "Warm-up" : cap(r.kind);
  if (!r.primary_muscle) return "";
  const others = r.other_muscles.map(human).join(", ");
  return cap(human(r.primary_muscle)) + (others ? ` · ${others}` : "");
}

export interface DoneOption { template_id: string; title: string; date: string; row: BankRow | null }
export interface PickerOptions { doneBefore: DoneOption[]; bank: BankRow[]; custom: string | null }

const BANK_LIMIT = 40;

/** Done before (history, newest first; bank name when known), then bank matches, then the custom name. */
export function pickerOptions(query: string, bank: BankRow[], last: LastIndex): PickerOptions {
  const q = normName(query);
  const byId = new Map(bank.map((r) => [r.id, r]));
  const names = (r: BankRow | null, title: string) => (r ? [r.name, ...r.aliases] : [title]).map(normName);
  const hit = (keys: string[]) => !q || keys.some((k) => k.includes(q));
  const doneBefore = Object.entries(last)
    .map(([id, e]) => ({ template_id: id, title: byId.get(id)?.name ?? e.title, date: e.date, row: byId.get(id) ?? null }))
    .filter((d) => hit([...names(d.row, d.title), normName(last[d.template_id].title)]))
    .sort((a, b) => b.date.localeCompare(a.date));
  if (!q) return { doneBefore, bank: [], custom: null };
  const seen = new Set(doneBefore.map((d) => d.template_id));
  const rank = (r: BankRow) => {
    const keys = names(r, r.name);
    if (keys.some((k) => k.startsWith(q))) return 0;
    if (keys.some((k) => k.split(" ").some((w) => w.startsWith(q)))) return 1;
    return 2;
  };
  const found = bank.filter((r) => !seen.has(r.id) && hit(names(r, r.name)))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)).slice(0, BANK_LIMIT);
  const exact = [...doneBefore.flatMap((d) => [...names(d.row, d.title), normName(last[d.template_id].title)]), ...found.flatMap((r) => names(r, r.name))].includes(q);
  return { doneBefore, bank: found, custom: exact ? null : query.trim() };
}

/** ADD / Enter with typed text: exact bank name or alias, else an exact history title, else a custom name. */
export function exactPick(query: string, bank: BankRow[], last: LastIndex): ExercisePick {
  const t = query.trim();
  const q = normName(t);
  const byId = new Map(bank.map((r) => [r.id, r]));
  const id = nameIndex(bank)[q];
  if (id) return { title: byId.get(id)!.name, template_id: id };
  const h = Object.entries(last).find(([, e]) => normName(e.title) === q);
  if (h) return { title: byId.get(h[0])?.name ?? h[1].title, template_id: h[0] };
  return { title: t, template_id: null };
}
