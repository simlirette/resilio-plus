// src/state/useBank.ts
// Exercise bank for the picker and Progress: the cached copy at once, refreshed once per app run.
import { useEffect, useState } from "react";
import type { BankRow } from "../lib/bank";
import { fetchBank, loadBankCache, saveBankCache } from "../lib/bankdata";
import { supabase } from "../lib/supabase";

let refreshing: Promise<BankRow[] | null> | null = null;

export function useBank(): BankRow[] {
  const [rows, setRows] = useState<BankRow[]>(() => loadBankCache() ?? []);
  useEffect(() => {
    let live = true;
    refreshing ??= fetchBank(supabase)
      .then((r) => { if (r.length) saveBankCache(r); return r; })
      .catch((e) => { console.warn("exercise bank refresh failed", e); refreshing = null; return null; }); // offline: retry on the next mount
    void refreshing.then((r) => { if (live && r?.length) setRows(r); });
    return () => { live = false; };
  }, []);
  return rows;
}
