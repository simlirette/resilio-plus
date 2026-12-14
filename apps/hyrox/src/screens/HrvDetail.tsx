// HRV detail (docs/design/hyrox-ui/wellness/wellness-handoff/screens/03). Full page over the tabs.
import { useState } from "react";
import { normalOf } from "../../supabase/functions/_shared/wellness";
import { Icon } from "../components/Icon";
import { addDays, dayLabel, shortDate } from "../lib/dates";
import type { WellnessData } from "../lib/wellnessdata";
import { byDay, dayShortUpper, firstDirect, flat, hrvBars, signed, sourceLabel, yRange } from "../lib/wellnessview";

const RANGES = [14, 28, 90] as const;

export default function HrvDetail({ w, day, today, onBack }: { w: WellnessData; day: string; today: string; onBack: () => void }) {
  const [range, setRange] = useState<(typeof RANGES)[number]>(28);
  const idx = byDay(w.days), all = flat(w.days);
  const n = normalOf(all, "hrv", day);
  const normal = n.state === "ready" ? n.median : null;
  const bars = hrvBars(idx, day, range);
  const [lo, hi] = yRange(bars.flatMap((b) => (b.hrv === null ? [] : [b.hrv])), normal);
  const pct = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  const hrv = n.today;
  const recent = Array.from({ length: 6 }, (_, i) => addDays(day, -i));
  const direct = firstDirect(w.days, "hrv");
  const withReading = n.nights;

  return (
    <div className="det" role="dialog" aria-label="Heart rate variability">
      <div className="det-top">
        <button className="det-back" aria-label="Back to wellness" onClick={onBack}><Icon name="chevron-left" size={18} />Wellness</button>
        <span className="det-kind">HEART RATE VARIABILITY</span>
      </div>
      <div className="det-body" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="w-row" style={{ alignItems: "flex-end" }}>
          <div>
            <div className="w-mute">{day === today ? `Last night · ${dayLabel(day)}` : `Night of ${dayLabel(day)}`}</div>
            <span className={`w-num${hrv === null ? " none" : ""}`} style={{ fontSize: 56 }}>{hrv ?? "—"}</span> <span className="w-mute" style={{ fontSize: 18 }}>ms</span>
          </div>
          {normal !== null && n.state === "ready" && n.delta !== null && (
            <div style={{ textAlign: "right" }}><div className="w-num" style={{ fontSize: 22 }}>{signed(Math.round(n.delta), 0)}</div><div className="w-mute">vs normal {Math.round(normal)}</div></div>
          )}
        </div>

        <div className="seg w-seg" role="group" aria-label="Range">
          {RANGES.map((r) => <button key={r} aria-pressed={range === r} onClick={() => setRange(r)}>{r} NIGHTS</button>)}
        </div>

        <div className={`w-chart${range === 90 ? " dense" : ""}`} aria-hidden="true" style={{ gap: range === 90 ? 1 : 3 }}>
          {bars.map((b) => b.hrv === null
            ? <div key={b.day} className="gap"><i /></div>
            : <div key={b.day} className={`bar${b.day === day ? " sel" : ""}`} style={{ height: pct(b.hrv) }} />)}
          {normal !== null && <div className="norm" style={{ bottom: pct(normal) }} />}
        </div>
        <div className="w-axis"><span>{shortDate(bars[0].day)}</span><span>{shortDate(day)}</span></div>
        <div className="w-axis" style={{ justifyContent: "flex-start", gap: 16 }}>
          {normal !== null && <span>- - Normal {Math.round(normal)} ms</span>}<span>○ No night recorded</span>
        </div>

        <section className="w-card" aria-label="What normal means">
          <span className="w-tt">What "normal" means</span>
          <p style={{ fontSize: 15, color: "var(--text-2)" }}>
            The middle value of the nights with an HRV reading in the 28 days before. Nights with no reading are skipped, never counted as zero. It shows once 7 nights exist.
          </p>
          <span className="w-mute">{withReading} of 28 nights have a reading.</span>
        </section>

        <span className="w-tt">Recent nights</span>
        <div className="w-nights">
          {recent.map((d) => {
            const v = idx.get(d)?.vals.hrv;
            const dn = normalOf(all, "hrv", d);
            const delta = typeof v === "number" && dn.state === "ready" ? Math.round(v - dn.median) : null;
            return (
              <div className="w-night" key={d}>
                <span className="d">{dayShortUpper(d)}</span>
                <span className="s">{typeof v === "number" ? sourceLabel("hrv", idx.get(d)?.src.hrv) : "NO NIGHT RECORDED"}</span>
                <span className={`w-num${typeof v === "number" ? "" : " none"}`}>{typeof v === "number" ? v : "—"}</span>
                <span className="dl">{delta === null ? "" : signed(delta, 0)}</span>
              </div>
            );
          })}
        </div>
        {direct && (
          <span className="w-mute">Nights before {shortDate(direct)} are Polar Loop history, stored by Intervals.icu. From {shortDate(direct)} they come straight from Polar.</span>
        )}
      </div>
    </div>
  );
}
