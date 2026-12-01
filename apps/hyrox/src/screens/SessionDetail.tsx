// 03 session details: full page over Plan / Today. When, title, 3 stats, coach note, then exercises (lifting),
// structure (run) or rounds + stations (HYROX). Bottom: START SESSION / RESUME / the watch line / VIEW YOUR LOG.
import { movedLine } from "../lib/overrides";
import { detailModel } from "../lib/planview";
import type { SessionRef } from "../lib/types";
import { Icon } from "../components/Icon";
import SessionAction, { type ActionHandlers } from "../components/SessionAction";
import { Title } from "../components/workout/parts";

export default function SessionDetail({ s, from, today, onBack, ...act }: {
  s: SessionRef; from: string; today: string; onBack: () => void;
} & ActionHandlers) {
  const d = detailModel(s);
  return (
    <div className="det" role="dialog" aria-label="Session details">
      <div className="det-top">
        <button className="det-back" aria-label={`Back to ${from.toLowerCase()}`} onClick={onBack}><Icon name="chevron-left" size={18} />{from}</button>
        <span className="det-kind">{d.kindLabel}</span>
      </div>
      <div className="det-body">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span className="det-when">{d.when}</span>
          <h1 className="det-title">{d.title}</h1>
          {s.movedFrom && <span className="moved-line">{movedLine(s)}</span>}
        </div>
        {d.stats.length > 0 && (
          <div className="det-stats">{d.stats.map((t) => <div key={t.k}><span className="v">{t.v}</span><span className="k">{t.k}</span></div>)}</div>
        )}
        {d.notes && <div className="det-notes">{d.notes}</div>}
        {[d.before, d.items.length > 0 ? { title: d.listTitle, items: d.items } : undefined, d.after]
          .filter((g): g is NonNullable<typeof g> => !!g && g.items.length > 0)
          .map((g) => (
            <section key={g.title} aria-label={g.title}>
              <h2 className="det-list-t">{g.title}</h2>
              <div className="det-items">
                {g.items.map((i, n) => (
                  <div className="det-item" key={n}>
                    <div className="r1"><span className="n"><Title title={i.name} /></span><span className="tg">{i.target}</span></div>
                    {i.sub && <span className="sb">{i.sub}</span>}
                  </div>
                ))}
              </div>
            </section>
          ))}
      </div>
      <div className="det-bar"><SessionAction s={s} today={today} {...act} /></div>
    </div>
  );
}
