// 11 one lift over time: last / best / next planned, best set per session (evenly spaced, gaps labelled),
// recent sessions.
import { chartModel, liftDetail } from "../lib/logview";
import { Icon, KindIcon } from "../components/Icon";
import { useApp } from "../state/AppState";

export default function ExerciseHistory({ templateId, today, onBack }: { templateId: string; today: string; onBack: () => void }) {
  const { logs, plan } = useApp();
  const d = liftDetail(logs, plan, templateId, today);
  const c = chartModel(d.history);
  const last = c.pts.at(-1);
  const path = c.pts.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ");
  return (
    <div className="det" role="dialog" aria-label="Exercise history">
      <div className="det-top">
        <button className="det-back" aria-label="Back to progress" onClick={onBack}><Icon name="chevron-left" size={18} />Progress</button>
      </div>
      <div className="det-body log run">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span className="kind-line"><KindIcon kind="strength" size={16} color="var(--text-3)" />{d.sub}</span>
          <h1 className="det-title big">{d.title}</h1>
        </div>
        <div className="det-stats three">{d.stats.map((t) => <div key={t.k}><span className="v">{t.v}</span><span className="k">{t.k}</span></div>)}</div>

        {c.pts.length > 0 && (
          <section className="psec" style={{ gap: 8 }}>
            <h2 className="bar-t">BEST SET PER SESSION · KG</h2>
            <svg width="100%" viewBox="0 0 354 190" role="img"
              aria-label={`Best set weight per session, ${d.history.map((p) => `${p.kg} kg`).join(", ")}`}>
              {c.grid.map((g) => (
                <g key={g.v}>
                  <line x1="34" x2="350" y1={g.y} y2={g.y} stroke={g.v === c.lo ? "var(--line)" : "var(--surface-2)"} />
                  <text x="0" y={g.y + 4} fill="var(--text-3)" fontSize="11" fontFamily="Inter, sans-serif">{g.v}</text>
                </g>
              ))}
              {c.gaps.map((g) => (
                <g key={g.x}>
                  <line x1={g.x} x2={g.x} y1="14" y2="166" stroke="var(--line)" strokeDasharray="3 4" />
                  <text x={g.x} y="182" fill="var(--text-3)" fontSize="11" fontFamily="Inter, sans-serif" textAnchor="middle">{g.label}</text>
                </g>
              ))}
              <path d={path} fill="none" stroke="var(--text-2)" strokeWidth="2" strokeLinejoin="round" />
              {c.pts.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={p.last ? 5 : 3.5} fill={p.last ? "var(--accent)" : "var(--text-2)"} />)}
              {last && <text x="350" y={last.y - 12} fill="var(--accent)" fontSize="13" fontWeight="600" fontFamily="Inter, sans-serif" textAnchor="end">{d.history.at(-1)!.kg}</text>}
              <text x="34" y="182" fill="var(--text-3)" fontSize="11" fontFamily="Inter, sans-serif">{c.first}</text>
              <text x="350" y="182" fill="var(--text-3)" fontSize="11" fontFamily="Inter, sans-serif" textAnchor="end">{c.lastLabel}</text>
            </svg>
          </section>
        )}

        <section style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ paddingBottom: 4 }}><h2 className="bar-t">RECENT SESSIONS</h2></div>
          {d.recent.map((r, i) => <div className="recent" key={i}><span className="d">{r.d}</span><span className="s">{r.s}</span></div>)}
          {!d.recent.length && <span className="empty-note" style={{ paddingTop: 8 }}>No session with a weight yet.</span>}
        </section>
      </div>
    </div>
  );
}
