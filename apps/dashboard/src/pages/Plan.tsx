import { isError, type ReadError } from "../api";
import { Section } from "../components/Section";
import { dateRange, fullDate } from "../format";
import { useApi } from "../useApi";

interface Week { number: number; start: string; end: string; phase: string; recovery: boolean; planned_km: number; logged_km: number | null; lifting: { focus: string; sets: number } | null }
interface Phase { name: string; first_week: number; last_week: number; weeks: number; current: boolean }
interface Paces { vdot: number; rows: { name: string; pace: string; goal: boolean }[] }
interface Session { name: string; exercise_count: number; groups: { group: string; exercises: string[] }[] }
interface PlanData { plan_missing: boolean; start: string; end: string; current_week: number | null; total_weeks: number; phases: Phase[]; weeks: Week[]; paces: Paces | ReadError; program: Session[] | ReadError }

const css = `
.phases{display:grid;gap:3px;margin-bottom:6px}.ph{background:var(--soft);padding:8px 10px;border-radius:4px;font-size:14px;min-width:0}.ph b{font-weight:600;display:block}.ph span{color:var(--t2);font-size:13px}.ph.on{background:#e9e9e9}
.lg{display:flex;justify-content:flex-end;gap:16px;color:var(--t2);font-size:13px;padding:18px 0 8px}.k{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
tr.cur td{background:var(--soft);font-weight:600}.mut{color:var(--t2);font-weight:400}
.track{position:relative;height:10px}.track i{position:absolute;left:0;top:0;bottom:0;border-radius:2px}.track .p{background:var(--bar)}.track .a{background:#111}
.pad10 td,.pad10 th{padding-left:10px;padding-right:10px}
.below{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:48px;padding-top:32px}.below td{padding:7px 0}.below td:last-child{text-align:right}
details{border-bottom:1px solid var(--line);padding:7px 0}summary{display:flex;justify-content:space-between;cursor:pointer;list-style:none}summary::-webkit-details-marker{display:none}summary span{color:var(--t2)}summary b{font-weight:400}summary b:before{content:"›";display:inline-block;width:14px;color:var(--t2)}details[open] summary b:before{transform:rotate(90deg)}
.gr{display:grid;grid-template-columns:92px minmax(0,1fr);gap:6px 12px;margin:8px 0 6px 14px;font-size:14px}`;

export function Plan() {
  const { data, error } = useApi<PlanData | ReadError>("/api/plan");
  if (error) return <p className="notice">{error}</p>;
  if (!data) return <p className="notice">Loading</p>;
  if (isError(data)) return <p className="notice">Couldn't read this data</p>;
  if (data.plan_missing) return <p className="notice">No plan found</p>;
  const max = Math.max(...data.weeks.map((w) => Math.max(w.planned_km, w.logged_km ?? 0)));
  return (
    <>
      <style>{css}</style>
      <div className="head"><h1>10K plan</h1><div className="lbl">{fullDate(data.start)} to {fullDate(data.end)}{data.current_week ? ` · Week ${data.current_week} of ${data.total_weeks}` : ""}</div></div>
      <div className="phases" style={{ gridTemplateColumns: data.phases.map((p) => `${p.weeks}fr`).join(" ") }}>
        {data.phases.map((p) => <div key={p.name} className={p.current ? "ph on" : "ph"}><b>{p.name}</b><span>{p.first_week === p.last_week ? `W${p.first_week}` : `W${p.first_week}–${p.last_week}`}</span></div>)}
      </div>
      <div className="lg"><span><i className="k" style={{ background: "var(--bar)" }} />Planned km</span><span><i className="k" style={{ background: "#111" }} />Logged km</span></div>
      <table className="pad10">
        <thead><tr><th>Week</th><th>Dates</th><th>Phase</th><th style={{ width: "30%" }}>Running</th><th className="r">Planned</th><th className="r">Logged</th><th>Lifting</th><th className="r">Sets</th></tr></thead>
        <tbody>
          {data.weeks.map((w) => (
            <tr key={w.number} className={w.number === data.current_week ? "cur" : ""}>
              <td>W{w.number}</td><td>{dateRange(w.start, w.end)}</td>
              <td>{w.phase}{w.recovery && <span className="mut"> · recovery</span>}</td>
              <td><div className="track" role="img" aria-label={`${w.planned_km} km planned${w.logged_km !== null ? `, ${w.logged_km} km logged` : ""}`}>
                <i className="p" style={{ width: `${(w.planned_km / max) * 100}%` }} />
                {!!w.logged_km && <i className="a" style={{ width: `${(w.logged_km / max) * 100}%` }} />}
              </div></td>
              <td className="r">{w.planned_km}</td>
              <td className="r">{w.logged_km === null ? <span className="mut">—</span> : w.logged_km.toFixed(1)}</td>
              <td>{w.lifting?.focus ?? "—"}</td><td className="r">{w.lifting?.sets ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="below">
        <section>
          <Section<Paces> value={data.paces}>
            {(paces) => (
              <>
                <h2>Running paces</h2><p className="sub">VDOT {paces.vdot}, per km</p>
                <table><tbody>{paces.rows.map((p) => (
                  <tr key={p.name}><td style={p.goal ? { fontWeight: 600 } : undefined}>{p.name}</td><td style={p.goal ? { fontWeight: 600 } : undefined}>{p.pace}</td></tr>
                ))}</tbody></table>
              </>
            )}
          </Section>
        </section>
        <section>
          <h2>Lifting program</h2><p className="sub">Fixed for the mesocycle, from Hevy</p>
          <Section<Session[]> value={data.program}>
            {(program) => program.map((s, i) => (
              <details key={s.name} open={i === 0}>
                <summary><b>{s.name}</b><span>{s.exercise_count} exercises</span></summary>
                <div className="gr">{s.groups.map((g) => (
                  <div key={g.group} style={{ display: "contents" }}><div style={{ color: "var(--t2)" }}>{g.group}</div><div>{g.exercises.map((x) => <div key={x}>{x}</div>)}</div></div>
                ))}</div>
              </details>
            ))}
          </Section>
        </section>
      </div>
    </>
  );
}
