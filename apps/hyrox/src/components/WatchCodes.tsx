// HYROX watch app window body (was Settings → Watch, unchanged): make a code for the Garmin watch app (shown once),
// list codes with last use, revoke. `onChange` hands the new list to the Profile row.
import { useCallback, useEffect, useState } from "react";
import { shortDate } from "../lib/dates";
import { supabase } from "../lib/supabase";
import { hashCode, makeCode, usedText, type WatchCode } from "../lib/watchcodes";

const COLS = "id,label,created_at,last_used_at,revoked_at";
const when = (iso: string) => shortDate(iso.slice(0, 10));

export default function WatchCodes({ athleteId, onChange }: { athleteId: string; onChange: (codes: WatchCode[]) => void }) {
  const [codes, setCodes] = useState<WatchCode[] | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("watch_tokens").select(COLS).order("created_at", { ascending: false });
    if (error) setErr("Could not load the codes. Are you online?");
    else { setErr(""); setCodes(data as WatchCode[]); onChange(data as WatchCode[]); }
  }, [onChange]);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    setBusy(true); setErr(""); setCopied(false);
    try {
      const code = makeCode();
      const { error } = await supabase.from("watch_tokens").insert({ athlete_id: athleteId, label: "Garmin watch", token_hash: await hashCode(code) });
      if (error) throw new Error(error.message);
      setFresh(code);
      await load();
    } catch { setErr("Could not create the code. Are you online?"); }
    setBusy(false);
  };

  const copy = async () => {
    if (!fresh) return;
    try { await navigator.clipboard.writeText(fresh); setCopied(true); } catch { setErr("Copy failed: press and hold the code to select it."); }
  };

  const revoke = async (id: string) => {
    const { error } = await supabase.from("watch_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", id);
    if (error) setErr("Could not revoke. Are you online?"); else await load();
  };

  return (
    <div className="pf-watch">
      <span className="pf-lead">
        Your Garmin watch app needs a code to fetch your next sessions and send back what you did.
        Make a code here, then type it into the watch app's settings in Garmin Connect on this phone.
        The code is shown once: if you lose it, revoke it and make a new one.
      </span>

      {fresh && (
        <div className="notes-box" role="status">
          <span className="k">YOUR NEW CODE · SHOWN ONCE</span>
          <span className="v" data-testid="watch-code" style={{ fontFamily: "ui-monospace, Menlo, monospace", wordBreak: "break-all", userSelect: "all", fontSize: 16 }}>{fresh}</span>
          <button className="btn-1" onClick={() => void copy()}>{copied ? "COPIED" : "COPY CODE"}</button>
        </div>
      )}

      <button className="btn-2" disabled={busy} onClick={() => void create()}>{busy ? "MAKING…" : "CREATE WATCH CODE"}</button>
      {err && <span className="pf-lead" role="alert">{err}</span>}

      {codes && codes.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column" }}>
          {codes.map((c) => (
            <div key={c.id} className={`did ${c.revoked_at ? "skip" : ""}`}>
              <div className="r1"><span className="n">{c.label}</span><span className="p">Made {when(c.created_at)}</span></div>
              <div className="ss"><span>{usedText(c, when)}</span></div>
              {!c.revoked_at && <button className="btn-2" aria-label={`Revoke ${c.label} made ${when(c.created_at)}`} onClick={() => void revoke(c.id)}>REVOKE</button>}
            </div>
          ))}
        </div>
      )}
      {codes && codes.length === 0 && <span className="pf-lead">No codes yet.</span>}
    </div>
  );
}
