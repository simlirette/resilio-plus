// 04 Log: every session, newest first, grouped by week. Filters ALL / LIFTING / RUNS / HYROX.
import { useState } from "react";
import { weekGroups, type LogFilter } from "../lib/logview";
import { Icon, KindIcon } from "../components/Icon";
import { useApp } from "../state/AppState";

const FILTERS: { f: LogFilter; label: string }[] = [
  { f: "all", label: "ALL" }, { f: "strength", label: "LIFTING" }, { f: "run", label: "RUNS" }, { f: "hyrox", label: "HYROX" },
];

export default function LogList({ today, onOpen }: { today: string; onOpen: (id: string) => void }) {
  const { logs } = useApp();
  const [filter, setFilter] = useState<LogFilter>("all");
  const groups = weekGroups(logs, today, filter);
  return (
    <div className="scr log">
      <div className="head-col"><h1 className="scr-title">LOG</h1><span className="scr-sub" style={{ fontSize: 14 }}>Every session you've done, newest first</span></div>
      <div className="filters" role="group" aria-label="Filter">
        {FILTERS.map((x) => <button key={x.f} aria-pressed={filter === x.f} onClick={() => setFilter(x.f)}>{x.label}</button>)}
      </div>
      {groups.map((g) => (
        <section className="lgroup" key={g.start} aria-label={g.title}>
          <div className="lgroup-head"><h2 className="bar-t">{g.title}</h2><span className="sm">{g.summary}</span></div>
          {g.rows.map((r) => (
            <button key={r.id} className="lrow" onClick={() => onOpen(r.id)}>
              <span className="dd"><span className="dw">{r.day}</span><span className="dn">{r.num}</span></span>
              <span className="tx">
                <span className="t1"><KindIcon kind={r.kind} size={16} /><span className="tt">{r.title}</span>{r.fromHevy && <span className="hevy">Hevy</span>}{r.fromWatch && <span className="hevy">Watch</span>}</span>
                <span className="mt">{r.meta}</span>
                {r.note && <span className="nt">{r.note}</span>}
              </span>
              <Icon name="chevron-right" size={16} color="var(--text-4)" />
            </button>
          ))}
        </section>
      ))}
      {!groups.length && <div className="empty-box"><span className="a">Nothing logged yet</span></div>}
    </div>
  );
}
