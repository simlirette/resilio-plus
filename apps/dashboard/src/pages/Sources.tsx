import { useState } from "react";
import { runSync } from "../api";
import { useApi } from "../useApi";

interface Connection { source: string; provides: string; provides_note: string; status: string; note: string; last_sync: string | null; last_sync_note: string; latest: string | null; records: number | null }
interface Calculation { number: string; calculation: string; score: string | null; stored_in: string }
interface SourcesData { connections: Connection[]; malformed: string[]; calculations: Calculation[] }

const css = `
.syncbtn{font:inherit;background:#111;color:#fff;border:0;border-radius:6px;padding:7px 14px;cursor:pointer}.syncbtn:hover{background:#333}.syncbtn:disabled{background:#999;cursor:default}
.src section{padding:8px 0 28px}.src h2{margin-bottom:8px}.ok{color:var(--g-text)}.bad{color:var(--r-text)}.warn{color:var(--y-text)}
code{font:13px Consolas,"Cascadia Mono",monospace;color:var(--t2);word-break:break-all}.msg{color:var(--t2);margin:0 12px 0 0}`;

function statusClass(c: Connection): string {
  if (c.note === "App in Testing mode") return "warn";
  return c.status === "Connected" ? "ok" : "bad";
}

export function Sources() {
  const { data, error, reload } = useApi<SourcesData>("/api/sources");
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const sync = async () => {
    setSyncing(true);
    setMessage(null);
    try {
      await runSync();
      setMessage("Sync finished");
    } catch (e) {
      setMessage((e as Error).message);
    }
    setSyncing(false);
    reload();
  };
  if (error) return <p className="notice">{error}</p>;
  if (!data) return <p className="notice">Loading</p>;
  return (
    <div className="src">
      <style>{css}</style>
      <div className="head">
        <h1>Sources</h1>
        <div style={{ display: "flex", alignItems: "center" }}>
          {message && <p className="msg" role="status">{message}</p>}
          <button className="syncbtn" disabled={syncing} onClick={sync}>{syncing ? "Syncing…" : "Sync now"}</button>
        </div>
      </div>
      {data.malformed.length > 0 && (
        <section>
          <h2>Couldn't read these files</h2>
          {data.malformed.map((f) => <div key={f}><code>{f}</code></div>)}
        </section>
      )}
      <section>
        <h2>Connections</h2>
        <table>
          <thead><tr><th style={{ width: "17%" }}>Source</th><th style={{ width: "27%" }}>Provides</th><th style={{ width: "22%" }}>Status</th><th style={{ width: "14%" }}>Last sync</th><th style={{ width: "10%" }}>Latest data</th><th>Records</th></tr></thead>
          <tbody>
            {data.connections.map((c) => (
              <tr key={c.source}>
                <td>{c.source}</td>
                <td>{c.provides}{c.provides_note && <small>{c.provides_note}</small>}</td>
                <td className={statusClass(c)}>{c.status}{c.note && <small>{c.note}</small>}</td>
                <td>{c.last_sync ?? "—"}{c.last_sync_note && <small>{c.last_sync_note}</small>}</td>
                <td>{c.latest ?? "—"}</td>
                <td>{c.records ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <h2>How each number is calculated</h2>
        <table>
          <thead><tr><th style={{ width: "17%" }}>Number</th><th style={{ width: "36%" }}>Calculation</th><th style={{ width: "22%" }}>Circle score</th><th>Stored in</th></tr></thead>
          <tbody>
            {data.calculations.map((c) => (
              <tr key={c.number}>
                <td>{c.number}</td><td>{c.calculation}</td>
                <td style={c.score ? undefined : { color: "var(--t2)" }}>{c.score ?? "No circle"}</td>
                <td><code>{c.stored_in}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
