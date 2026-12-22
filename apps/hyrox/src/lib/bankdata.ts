// src/lib/bankdata.ts
// The exercise bank from Supabase (read-only) and its offline copy in localStorage.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BankRow } from "./bank";

export const BANK_CACHE_KEY = "hyrox-bank";
const PAGE = 1000;
const COLS = "id,name,aliases,primary_muscle,other_muscles,equipment,kind";

export async function fetchBank(client: SupabaseClient): Promise<BankRow[]> {
  const out: BankRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client.from("exercise_bank").select(COLS).order("name").range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as BankRow[];
    out.push(...page);
    if (page.length < PAGE) return out;
  }
}

export function loadBankCache(): BankRow[] | null {
  try {
    const v = localStorage.getItem(BANK_CACHE_KEY);
    const rows = v ? (JSON.parse(v) as { rows?: BankRow[] }).rows : null;
    return Array.isArray(rows) ? rows : null;
  } catch { return null; }
}

export function saveBankCache(rows: BankRow[]): void {
  try { localStorage.setItem(BANK_CACHE_KEY, JSON.stringify({ rows, at: new Date().toISOString() })); } catch { /* quota / private mode */ }
}
