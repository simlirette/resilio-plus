import { dayNames } from "../format";

export interface StepsDay { date: string; steps: number | null }

const W = 360, H = 150, T = 18, B = 22, GAP = 8;

function weekday(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return dayNames[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7];
}

function short(steps: number): string {
  return steps >= 1000 ? `${(steps / 1000).toFixed(1)}k` : String(steps);
}

export function StepsChart({ days, today }: { days: StepsDay[]; today: string }) {
  const known = days.filter((d) => d.steps !== null);
  if (known.length === 0) return <p className="lbl" style={{ marginTop: 20 }}>No steps data yet</p>;
  const max = Math.max(...known.map((d) => d.steps as number), 1);
  const step = W / days.length;
  const bar = Math.min(32, step - GAP);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const summary = days.map((d) => `${d.date}: ${d.steps ?? "no data"}`).join(", ");
  return (
    <div style={{ marginTop: 20 }}>
      <p className="lbl" style={{ marginBottom: 4 }}>Steps, last 7 days</p>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Daily steps. ${summary}`}>
        <line x1="0" x2={W} y1={H - B} y2={H - B} stroke="#c3c2b7" />
        {days.map((d, i) => {
          const cx = step * i + step / 2;
          return (
            <g key={d.date}>
              {d.steps !== null && d.steps > 0 && (
                <>
                  <rect x={cx - bar / 2} y={y(d.steps)} width={bar} height={H - B - y(d.steps)} rx="2" fill={d.date === today ? "#bbb" : "#111"}>
                    <title>{`${d.date}: ${d.steps.toLocaleString("en")} steps`}</title>
                  </rect>
                  <text x={cx} y={y(d.steps) - 4} textAnchor="middle" fontSize="11" fill="var(--t)">{short(d.steps)}</text>
                </>
              )}
              <text x={cx} y={H - 6} textAnchor="middle" fontSize="12" fill={d.date === today ? "var(--t)" : "var(--t2)"}>{weekday(d.date)}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
