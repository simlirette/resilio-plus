// Wellness gauges, day rings and sparklines. Decorative: the numbers are always in text next to them.
import { sparkPath } from "../lib/wellnessview";

/** 270° gauge from 135°. `frac` null = track only; `dashed` = no value at all (full dashed circle). */
export function Gauge({ size, r, stroke, frac, tick = false, dashed = false }: {
  size: number; r: number; stroke: number; frac: number | null; tick?: boolean; dashed?: boolean;
}) {
  const c = size / 2, C = 2 * Math.PI * r, arc = 0.75 * C;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="w-gauge">
      {dashed ? (
        <circle cx={c} cy={c} r={r} fill="none" stroke="var(--line-strong)" strokeWidth={stroke * 0.6} strokeDasharray="3 4" />
      ) : (
        <g transform={`rotate(135 ${c} ${c})`}>
          <circle cx={c} cy={c} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${arc} ${C}`} />
          {frac != null && frac > 0 && (
            <circle cx={c} cy={c} r={r} fill="none" stroke="var(--text)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${arc * frac} ${C}`} />
          )}
          {tick && (
            <line x1={c + r - stroke / 2 - 4} y1={c} x2={c + r + stroke / 2 + 4} y2={c} stroke="var(--text-3)" strokeWidth={3}
              strokeLinecap="round" transform={`rotate(${0.8 * 270} ${c} ${c})`} />
          )}
        </g>
      )}
    </svg>
  );
}

/** Week-strip ring: 34 px, r 14, stroke 4, fills clockwise from the top. */
export function Ring({ frac, selected, empty }: { frac: number | null; selected: boolean; empty: boolean }) {
  const C = 2 * Math.PI * 14;
  return (
    <svg width={34} height={34} viewBox="0 0 34 34" aria-hidden="true">
      <circle cx={17} cy={17} r={14} fill="none" stroke="var(--line-strong)" strokeWidth={4} strokeDasharray={empty ? "3 4" : undefined} />
      {frac != null && frac > 0 && (
        <circle cx={17} cy={17} r={14} fill="none" stroke={selected ? "var(--text)" : "var(--text-3)"} strokeWidth={4}
          strokeLinecap="round" strokeDasharray={`${C * frac} ${C}`} transform="rotate(-90 17 17)" />
      )}
    </svg>
  );
}

export function Spark({ points }: { points: (number | null)[] }) {
  const d = sparkPath(points, 100, 20);
  return (
    <svg className="w-spark" viewBox="-2 -2 104 24" preserveAspectRatio="none" aria-hidden="true">
      {d && <path d={d} fill="none" stroke="var(--text-2)" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />}
    </svg>
  );
}
