// One station variant over time: every result, newest first, best marked, target gap when the plan gives one.
import { dayLabel, fmtS } from "../lib/dates";
import { signedTime, type BoardRow } from "../lib/stations";
import { Icon, KindIcon } from "../components/Icon";

const SRC: Record<string, string> = { watch: "Watch", app: "Phone", strava: "Strava", hevy: "Hevy" };

export default function StationHistory({ row, onBack }: { row: BoardRow; onBack: () => void }) {
  return (
    <div className="det" role="dialog" aria-label="Station history">
      <div className="det-top">
        <button className="det-back" aria-label="Back to progress" onClick={onBack}><Icon name="chevron-left" size={18} />Progress</button>
      </div>
      <div className="det-body log run">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span className="kind-line"><KindIcon kind="hyrox" size={16} color="var(--text-3)" />{row.variant || "Station"}</span>
          <h1 className="det-title big">{row.name.toUpperCase()}</h1>
        </div>
        <div className="det-stats three">
          <div><span className="v">{fmtS(row.last)}</span><span className="k">Last</span></div>
          <div><span className="v">{fmtS(row.best)}</span><span className="k">Best</span></div>
          <div><span className="v">{row.target != null ? fmtS(row.target) : "—"}</span><span className="k">{row.gap != null ? `Target · ${signedTime(row.gap)}` : "Target"}</span></div>
        </div>
        <section style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ paddingBottom: 4 }}><h2 className="bar-t">ALL RESULTS</h2></div>
          {row.results.map((r) => (
            <div className="recent" key={`${r.logId}:${r.at}:${r.seconds}`}>
              <span className="d">{dayLabel(r.date)}</span>
              <span className="s">{fmtS(r.seconds)}{r.seconds === row.best ? " · BEST" : ""} · {SRC[r.source] ?? r.source}</span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
