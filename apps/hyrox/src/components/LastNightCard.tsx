// Today's "Last night" card (wellness-handoff/screens/02). Opens the Wellness tab on today.
import { normalOf } from "../../supabase/functions/_shared/wellness";
import type { WellnessData } from "../lib/wellnessdata";
import { byDay, flat, fmtDurShort, pageState, ringFraction, signed, val } from "../lib/wellnessview";
import { Icon } from "./Icon";
import { Gauge } from "./WellnessGraphics";

export default function LastNightCard({ w, today, onOpen }: { w: WellnessData | null; today: string; onOpen: () => void }) {
  if (!w) return null;
  const ps = pageState(w.days, w.states, today, new Date());
  if (ps.nothingSynced) return null;
  const idx = byDay(w.days);
  const n = normalOf(flat(w.days), "hrv", today);
  const hrv = val(idx, today, "hrv"), sleep = val(idx, today, "sleepSecs"), shr = val(idx, today, "avgSleepingHR");
  const missing = hrv === null && sleep === null;
  const delta = n.state === "ready" && n.delta !== null ? signed(Math.round(n.delta), 0) : null;
  const label = missing ? "Last night not in yet. Open Wellness"
    : `Last night: HRV ${hrv ?? "no value"} ms, sleep ${fmtDurShort(sleep)}, sleeping HR ${shr ?? "no value"}. Open Wellness`;
  return (
    <button className="w-card w-ln" onClick={onOpen} aria-label={label}>
      <div className="w-row"><span className="w-tt">Last night</span><span className="w-mute" style={{ display: "flex", alignItems: "center", gap: 2 }}>Wellness<Icon name="chevron-right" size={16} /></span></div>
      {missing ? <span className="w-mute" style={{ fontSize: 15 }}>Last night not in yet</span> : (
        <div className="w-ln-cols">
          <div>
            <Gauge size={46} r={18} stroke={5} frac={ringFraction(hrv, n.state === "ready" ? n.median : null)} />
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span><span className="w-num">{hrv ?? "—"}</span> <span className="k">ms</span></span>
              <span className="k">HRV{delta ? ` · ${delta}` : ""}</span>
            </div>
          </div>
          <div><span className="w-num">{fmtDurShort(sleep)}</span><span className="k">Sleep</span></div>
          <div><span className="w-num">{shr ?? "—"}</span><span className="k">Sleeping HR</span></div>
        </div>
      )}
    </button>
  );
}
