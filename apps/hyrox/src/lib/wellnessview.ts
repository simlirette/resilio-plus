// Wellness rows as the app reads them (wellness_days, 2a). Pure: no React, no I/O.
// Missing stays missing: a field with no value is null here, never 0.
import type { DayRow, FlatDay } from "../../supabase/functions/_shared/wellness";

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export const byDay = (rows: readonly DayRow[]) => new Map(rows.map((r) => [r.day, r]));
export const flat = (rows: readonly DayRow[]): FlatDay[] => rows.map((r) => ({ ...r.vals, day: r.day }));
export function val(idx: Map<string, DayRow>, day: string, field: string): number | null {
  const v = idx.get(day)?.vals[field];
  return isNum(v) ? v : null;
}
