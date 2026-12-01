// Local-date helpers. Dates are ISO "YYYY-MM-DD" strings in the phone's time zone.

const pad = (n: number) => String(n).padStart(2, "0");
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const toIso = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const parseIso = (s: string): Date => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export const todayIso = (): string => toIso(new Date());

export const addDays = (s: string, n: number): string => {
  const d = parseIso(s);
  d.setDate(d.getDate() + n);
  return toIso(d);
};

export const daysBetween = (a: string, b: string): number =>
  Math.round((parseIso(b).getTime() - parseIso(a).getTime()) / 864e5);

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Three-letter month, fixed ("Sep", never the browser's "Sept"). */
export const monShort = (d: Date): string => MON[d.getMonth()];

export const shortDate = (s: string): string => `${parseIso(s).getDate()} ${monShort(parseIso(s))}`;

export const dayLabel = (s: string): string => `${DOW[(parseIso(s).getDay() + 6) % 7]} ${shortDate(s)}`;

export const fmtS = (s: number | null | undefined): string => {
  const v = Math.max(0, Math.round(s ?? 0));
  return `${Math.floor(v / 60)}:${pad(v % 60)}`;
};

/** "23:30" → 1410, "1:02:03" → 3723, "25" (minutes) → 1500. Empty or invalid → null. */
export const parseDuration = (s: string): number | null => {
  const t = s.trim();
  if (!t || !/^\d+(:\d{1,2}){0,2}$/.test(t)) return null;
  const parts = t.split(":").map(Number);
  if (parts.length === 1) return parts[0] * 60;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
};

export const cap = (s: string | null | undefined): string =>
  String(s ?? "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** Hevy stores lb-converted floats (77.11079…); show and suggest weights to the nearest 0.5 kg. */
export const roundKg = (v: number | null | undefined): number | null => (v == null ? null : Math.round(v * 2) / 2);

/** Workout clock: "0:42", "12:05", "1:22:15". */
export const fmtHMS = (s: number | null | undefined): string => {
  const v = Math.max(0, Math.floor(s ?? 0));
  const h = Math.floor(v / 3600);
  return h ? `${h}:${pad(Math.floor((v % 3600) / 60))}:${pad(v % 60)}` : fmtS(v);
};
