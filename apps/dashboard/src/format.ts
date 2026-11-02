const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return [y, m, d];
}
function weekday(iso: string): number {
  const [y, m, d] = parts(iso);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

export const dayNames = DAYS;
export const dayNum = (iso: string) => parts(iso)[2];
export const shortDate = (iso: string) => { const [, m, d] = parts(iso); return `${d} ${MONTHS[m - 1]}`; };
export const fullDate = (iso: string) => { const [y, m, d] = parts(iso); return `${d} ${MONTHS[m - 1]} ${y}`; };
export const dayShort = (iso: string) => `${DAYS[weekday(iso)]} ${dayNum(iso)}`;
export const dayLong = (iso: string) => `${DAYS[weekday(iso)]} ${fullDate(iso)}`;
export const dayMonth = (iso: string) => { const [, m, d] = parts(iso); return `${DAYS[weekday(iso)]} ${d} ${MONTHS[m - 1]}`; };
export const monthTitle = (ym: string) => { const [y, m] = ym.split("-").map(Number); return `${FULL[m - 1]} ${y}`; };
export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const when = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${when.getUTCFullYear()}-${String(when.getUTCMonth() + 1).padStart(2, "0")}`;
}
export function dateRange(a: string, b: string): string {
  const [, am, ad] = parts(a);
  const [, bm, bd] = parts(b);
  return am === bm ? `${ad}–${bd} ${MONTHS[am - 1]}` : `${ad} ${MONTHS[am - 1]} – ${bd} ${MONTHS[bm - 1]}`;
}
export function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  return `${m}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
}
export function updatedAt(iso: string): string {
  const when = new Date(iso);
  return `${when.getDate()} ${MONTHS[when.getMonth()]}, ${String(when.getHours()).padStart(2, "0")}:${String(when.getMinutes()).padStart(2, "0")}`;
}
