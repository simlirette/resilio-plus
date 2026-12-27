// Every icon of the design (docs/design/hyrox-ui/screens), paths copied exactly. HYROX is the letter H.
import type { CSSProperties } from "react";

export type IconName =
  | "dumbbell" | "shoe" | "chevron-down" | "chevron-up" | "chevron-right" | "chevron-left"
  | "info" | "play" | "start" | "stop" | "check" | "house" | "calendar" | "lines" | "bars" | "watch" | "swap" | "pulse"
  | "pencil" | "repeat" | "trash" | "ladder" | "grip" | "more" | "person";

const STROKE: Partial<Record<IconName, { d: string[]; w: number; join?: boolean; circle?: boolean }>> = {
  dumbbell: { d: ["M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12"], w: 2 },
  shoe: { d: ["M3 8l4 1.5L9 7h3l3 4 5 1.2c1.2.3 2 1.2 2 2.3V16H3z", "M3 19.5h19", "M10.5 9.5l1.2 1.6M12.8 8.8l1.2 1.6"], w: 2, join: true },
  "chevron-down": { d: ["M6 9l6 6 6-6"], w: 2, join: true },
  "chevron-up": { d: ["M6 15l6-6 6 6"], w: 2.4, join: true },
  "chevron-right": { d: ["M9 6l6 6-6 6"], w: 2, join: true },
  "chevron-left": { d: ["M15 6l-6 6 6 6"], w: 2, join: true },
  info: { d: ["M12 11v6M12 7.5v.5"], w: 2, circle: true },
  check: { d: ["M5 12.5l4.5 4.5L19 7.5"], w: 2.4, join: true },
  house: { d: ["M4 11l8-7 8 7v9h-5v-6H9v6H4z"], w: 2, join: true },
  lines: { d: ["M5 6h14M5 12h14M5 18h9"], w: 2 },
  bars: { d: ["M5 20v-6M10 20V9M15 20v-9M20 20V5"], w: 2 },
  watch: { d: ["M12 10v3l2 2M9 3h6"], w: 2, circle: true },
  pulse: { d: ["M3 12h4l2-5 4 10 2-5h6"], w: 2, join: true },
  swap: { d: ["M7 4L3 8l4 4", "M3 8h13", "M17 20l4-4-4-4", "M21 16H8"], w: 2, join: true },
  // Session builder (docs/design/hyrox-ui/session-builder).
  pencil: { d: ["M4 20h4L19 9l-4-4L4 16z"], w: 2, join: true },
  repeat: { d: ["M20 12a8 8 0 1 1-2.3-5.7M20 4v4h-4"], w: 2.2 },
  trash: { d: ["M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"], w: 2 },
  ladder: { d: ["M4 6h16M7 12h10M10 18h4"], w: 2 },
};
/** Filled dots: the drag grip (six) and the ⋮ menu (three). */
const DOTS: Partial<Record<IconName, [number, number][]>> = {
  grip: [[4, 6], [10, 6], [4, 12], [10, 12], [4, 18], [10, 18]],
  more: [[12, 5], [12, 12], [12, 19]],
};

export function Icon({ name, size = 20, color = "currentColor", strokeWidth, style, label }: {
  name: IconName; size?: number; color?: string; strokeWidth?: number; style?: CSSProperties; label?: string;
}) {
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
  if (name === "play")
    return <svg width={size} height={size} viewBox="0 0 24 24" style={style} {...a11y}><path d="M7 4.5v15l12.5-7.5z" fill={color} /></svg>;
  if (name === "start")
    return <svg width={size} height={size} viewBox="0 0 24 24" style={style} {...a11y}><path d="M6 4v16l14-8z" fill={color} /></svg>;
  if (name === "stop")
    return <svg width={size} height={size} viewBox="0 0 24 24" style={style} {...a11y}><rect x="4" y="4" width="16" height="16" rx="2.5" fill={color} /></svg>;
  if (name === "calendar")
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth ?? 2}
        strokeLinecap="round" strokeLinejoin="round" style={style} {...a11y}>
        <rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" />
      </svg>
    );
  if (name === "person")
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth ?? 2}
        strokeLinecap="round" style={style} {...a11y}>
        <circle cx="12" cy="8" r="4" /><path d="M4.5 20c.8-4 3.7-6 7.5-6s6.7 2 7.5 6" />
      </svg>
    );
  const dots = DOTS[name];
  if (dots)
    return (
      <svg width={name === "grip" ? size * 0.7 : size} height={size} viewBox={name === "grip" ? "0 0 14 24" : "0 0 24 24"} fill={color} style={style} {...a11y}>
        {dots.map(([cx, cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={name === "grip" ? 1.7 : 1.8} />)}
      </svg>
    );
  const s = STROKE[name]!;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth ?? s.w}
      strokeLinecap="round" strokeLinejoin={s.join ? "round" : undefined} style={style} {...a11y}>
      {s.circle && (name === "watch" ? <circle cx="12" cy="13" r="7" /> : <circle cx="12" cy="12" r="9" />)}
      {s.d.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

/** Session kind mark: dumbbell (lifting), shoe (run), H (HYROX). */
export function KindIcon({ kind, size = 16, color = "var(--text-2)" }: { kind: "strength" | "run" | "hyrox"; size?: number; color?: string }) {
  if (kind === "hyrox")
    return <span aria-hidden="true" className="kind-h" style={{ width: size, fontSize: size + 1, color }}>H</span>;
  return <Icon name={kind === "run" ? "shoe" : "dumbbell"} size={size} color={color} />;
}
