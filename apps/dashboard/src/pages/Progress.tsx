import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ReadError, Ring as RingData } from "../api";
import { Ring } from "../components/Ring";
import { Section } from "../components/Section";
import { shortDate } from "../format";
import { useApi } from "../useApi";

interface Load { date: string; fitness: number; fatigue: number }
interface Running { start: string; km: number }
interface Strength { name: string; values: number[]; best: number; latest: number }
interface HardSets { week_start: string; week_end: string; groups: { group: string; sets: number; mev: number; mav: number }[] }
interface ProgressData { rings: RingData[] | ReadError; load: Load[] | ReadError; running: Running[] | ReadError; strength: Strength[] | ReadError; hard_sets: HardSets | ReadError | null }

const css = `
.rings6{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:16px}.rings6 .ring{width:80px;height:80px}
.v{display:grid;grid-template-columns:88px 1fr 26px;gap:8px;align-items:center;margin:5px 0;font-size:14px}.vt{position:relative;height:12px;background:var(--soft);border-radius:2px}.vr{position:absolute;top:0;bottom:0;background:#dcdcdc}.vb{position:absolute;left:0;top:4px;height:4px;background:#111;border-radius:2px}.vs{text-align:right}
.key{color:var(--t2);font-size:13px;margin-top:8px}.key i{display:inline-block;width:18px;height:10px;background:#dcdcdc;margin-right:5px;vertical-align:-1px}`;

const AXIS = { fontSize: 12, fill: "#6b6b6b" };

function Spark({ values, label }: { values: number[]; label: string }) {
  const w = 130, h = 26;
  const min = Math.min(...values), max = Math.max(...values);
  const x = (i: number) => (values.length === 1 ? w / 2 : 3 + (i * (w - 8)) / (values.length - 1));
  const y = (v: number) => h - 4 - ((v - min) * (h - 8)) / (max - min || 1);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label}>
      <polyline fill="none" stroke="#111" strokeWidth="1.5" points={values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r="2.5" fill="#111" />
    </svg>
  );
}

export function Progress() {
  const { data, error } = useApi<ProgressData>("/api/progress");
  if (error) return <p className="notice">{error}</p>;
  if (!data) return <p className="notice">Loading</p>;
  return (
    <>
      <style>{css}</style>
      <div className="head"><h1>Progress</h1><div className="lbl">Last 12 weeks</div></div>
      <section className="block">
        <Section<RingData[]> value={data.rings}>
          {(rings) => <div className="rings6">{rings.map((r) => <Ring key={r.name} ring={r} stacked />)}</div>}
        </Section>
      </section>
      <section className="block two">
        <div>
          <h2>Training base and fatigue</h2><p className="sub">Training load per day</p>
          <Section<Load[]> value={data.load}>
            {(load) => (
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={load} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#e6e6e6" />
                  <XAxis dataKey="date" tickFormatter={shortDate} tick={AXIS} minTickGap={70} axisLine={{ stroke: "#c3c2b7" }} tickLine={false} />
                  <YAxis tick={AXIS} axisLine={false} tickLine={false} />
                  <Tooltip labelFormatter={(v) => shortDate(String(v))} formatter={(v: unknown) => Number(v).toFixed(1)} />
                  <Line type="linear" dataKey="fatigue" name="Fatigue" stroke="#999" strokeWidth={1.5} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
                  <Line type="linear" dataKey="fitness" name="Training base" stroke="#111" strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </Section>
          <p className="key" style={{ marginTop: 4 }}>Solid: Training base. Dashed: Fatigue.</p>
        </div>
        <div>
          <h2>Running</h2><p className="sub">km per week</p>
          <Section<Running[]> value={data.running}>
            {(running) => (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={running} margin={{ top: 16, right: 0, left: -20, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#e6e6e6" />
                  <XAxis dataKey="start" tickFormatter={shortDate} tick={AXIS} minTickGap={40} axisLine={{ stroke: "#c3c2b7" }} tickLine={false} />
                  <YAxis tick={AXIS} axisLine={false} tickLine={false} />
                  <Tooltip labelFormatter={(v) => `Week of ${shortDate(String(v))}`} formatter={(v: unknown) => `${Number(v).toFixed(1)} km`} cursor={{ fill: "#f6f6f6" }} />
                  <Bar dataKey="km" name="Running" fill="#111" radius={[2, 2, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Section>
        </div>
      </section>
      <section className="block two">
        <div>
          <h2>Strength</h2><p className="sub">Estimated 1RM in kg</p>
          <Section<Strength[]> value={data.strength}>
            {(lifts) => lifts.length === 0 ? <p className="notice">No lifts logged yet</p> : (
              <table>
                <thead><tr><th>Lift</th><th /><th className="r">Best</th><th className="r">Latest</th></tr></thead>
                <tbody>{lifts.map((l) => (
                  <tr key={l.name}><td>{l.name}</td><td><Spark values={l.values} label={`${l.name} trend`} /></td><td className="r">{l.best}</td><td className="r">{l.latest}</td></tr>
                ))}</tbody>
              </table>
            )}
          </Section>
        </div>
        <div>
          <h2>Hard sets per muscle</h2>
          <Section<HardSets> value={data.hard_sets} empty="No lifting logged yet">
            {(sets) => (
              <>
                <p className="sub">{shortDate(sets.week_start)} to {shortDate(sets.week_end)}, latest week with lifting</p>
                {sets.groups.map((g) => (
                  <div className="v" key={g.group}>
                    <span>{g.group}</span>
                    <span className="vt" role="img" aria-label={`${g.group}: ${g.sets} sets, range ${g.mev} to ${g.mav}`}>
                      <i className="vr" style={{ left: `${(g.mev / 24) * 100}%`, width: `${((g.mav - g.mev) / 24) * 100}%` }} />
                      <i className="vb" style={{ width: `${Math.min(g.sets / 24, 1) * 100}%` }} />
                    </span>
                    <span className="vs">{g.sets}</span>
                  </div>
                ))}
                <p className="key"><i />Productive range (MEV to MAV)</p>
              </>
            )}
          </Section>
        </div>
      </section>
    </>
  );
}
