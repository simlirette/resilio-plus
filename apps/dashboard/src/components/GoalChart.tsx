import { clock } from "../format";

interface Point { date: string; seconds: number }
export interface Goal {
  title: string; target_seconds: number; target_date: string; days_left: number;
  now_seconds: number | null; estimate: Point[]; needed: { from: Point; to: Point } | null;
}

const W = 680, H = 210, L = 44, R = 70, T = 12, B = 26;
const ms = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).getTime();

export function GoalChart({ goal, today }: { goal: Goal; today: string }) {
  const needed = goal.needed;
  if (!needed || goal.estimate.length === 0) return <p className="lbl" style={{ marginTop: 12 }}>No race or test yet</p>;
  const all = [...goal.estimate, needed.from, needed.to];
  const seconds = all.map((p) => p.seconds);
  const top = Math.floor(Math.min(...seconds) / 120) * 120;
  const bottom = Math.ceil(Math.max(...seconds) / 120) * 120 + 60;
  const start = Math.min(...all.map((p) => ms(p.date)));
  const end = ms(goal.target_date);
  const x = (iso: string) => L + ((ms(iso) - start) / (end - start)) * (W - L - R);
  const y = (s: number) => T + ((s - top) / (bottom - top)) * (H - T - B);

  const ticks: number[] = [];
  for (let s = top; s <= bottom; s += 120) ticks.push(s);
  const months: { iso: string; label: string }[] = [];
  const cursor = new Date(start);
  cursor.setUTCDate(1);
  cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  while (cursor.getTime() <= end) {
    months.push({ iso: cursor.toISOString().slice(0, 10), label: cursor.toLocaleString("en", { month: "short", timeZone: "UTC" }) });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  const last = goal.estimate[goal.estimate.length - 1];
  const summary = `Estimated 10K time ${goal.now_seconds ? clock(goal.now_seconds) : "unknown"} against a goal of ${clock(goal.target_seconds)}.`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={summary} style={{ marginTop: 12 }}>
      <title>{summary}</title>
      {ticks.map((s) => (
        <g key={s}>
          <line x1={L} x2={W - R} y1={y(s)} y2={y(s)} stroke="var(--line)" />
          <text x={L - 8} y={y(s) + 4} textAnchor="end" fontSize="12" fill="var(--t2)">{clock(s)}</text>
        </g>
      ))}
      {months.map((m) => <text key={m.iso} x={x(m.iso)} y={H - 6} textAnchor="middle" fontSize="12" fill="var(--t2)">{m.label}</text>)}
      <line x1={x(today)} x2={x(today)} y1={T} y2={H - B} stroke="#bbb" />
      <text x={x(today)} y={T - 2} textAnchor="middle" fontSize="11" fill="var(--t2)">Today</text>
      <line x1={x(needed.from.date)} y1={y(needed.from.seconds)} x2={x(needed.to.date)} y2={y(needed.to.seconds)} stroke="#999" strokeWidth="1.5" strokeDasharray="5 4" />
      <text x={(x(today) + x(goal.target_date)) / 2 + 18} y={y((needed.from.seconds + needed.to.seconds) / 2) - 4} fontSize="12" fill="var(--t2)">Needed</text>
      {goal.estimate.slice(1).map((p, i) => (
        <line key={p.date} x1={x(goal.estimate[i].date)} y1={y(goal.estimate[i].seconds)} x2={x(p.date)} y2={y(goal.estimate[i].seconds)} stroke="#111" strokeWidth="2" />
      ))}
      {goal.estimate.map((p) => (
        <circle key={p.date} cx={x(p.date)} cy={y(p.seconds)} r="4" fill="#111"><title>{`${p.date}: ${clock(p.seconds)}`}</title></circle>
      ))}
      {last && <text x={x(last.date) - 8} y={y(last.seconds) + 18} textAnchor="end" fontSize="12" fill="var(--t)">Estimate {clock(last.seconds)}</text>}
      <circle cx={x(goal.target_date)} cy={y(goal.target_seconds)} r="4" fill="#fff" stroke="#111" strokeWidth="2" />
      <text x={x(goal.target_date) + 9} y={y(goal.target_seconds) + 4} fontSize="12" fill="var(--t)">Goal {clock(goal.target_seconds)}</text>
    </svg>
  );
}
