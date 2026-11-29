import type { Ring as RingData } from "../api";

const RADIUS = 38;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const COLORS = { green: "var(--g)", yellow: "var(--y)", red: "var(--r)" };

export function Ring({ ring, stacked = false }: { ring: RingData; stacked?: boolean }) {
  const on = ring.score !== null;
  const score = ring.score ?? 0;
  const label = on ? `${ring.name}: ${score} out of 100` : `${ring.name}: no score`;
  return (
    <div className={stacked ? "ind stack" : "ind"}>
      <svg className="ring" viewBox="0 0 96 96" role="img" aria-label={label}>
        <circle className="track" cx="48" cy="48" r={RADIUS} />
        {on && score > 0 && ring.color && (
          <circle className="arc" cx="48" cy="48" r={RADIUS} stroke={COLORS[ring.color]}
            strokeDasharray={`${(score / 100) * CIRCUMFERENCE} ${CIRCUMFERENCE}`} transform="rotate(-90 48 48)" />
        )}
        <text x="48" y="49" className={on ? "" : "off"}>{on ? score : "—"}</text>
      </svg>
      <div><b>{ring.name}</b><span>{ring.raw}</span></div>
    </div>
  );
}
