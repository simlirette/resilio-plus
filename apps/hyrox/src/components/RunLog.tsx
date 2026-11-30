import { useEffect, useRef, useState } from "react";
import { fmtS, parseDuration } from "../lib/dates";
import { patchLog } from "../lib/logs";
import type { RunWorkout, SessionLog } from "../lib/types";
import { NumInput } from "./ui";

export default function RunLog({ log, run, commit }: { log: SessionLog; run: RunWorkout | null; commit: (l: SessionLog) => void }) {
  const dur = log.payload.duration_seconds ?? null;
  const [time, setTime] = useState(dur ? fmtS(dur) : "");
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setTime(dur ? fmtS(dur) : ""); }, [dur]);
  return (
    <div className="card">
      {run && (
        <>
          <div className="tgt">
            {run.distance_km} km{run.pace_range ? ` · ${run.pace_range}/km` : ""}
            {run.hr_range_low && run.hr_range_high ? ` · HR ${run.hr_range_low}–${run.hr_range_high}` : ""}
          </div>
          {run.notes && <div className="note">{run.notes}</div>}
        </>
      )}
      <p className="mute">Record it on your Garmin as usual. Adding what you did here is optional; Strava matching comes in a later version.</p>
      <div className="sets" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <span className="h">Distance (km)</span><span className="h">Time (mm:ss)</span>
        <NumInput label="Distance in km" value={log.payload.distance_km ?? null} placeholder={run?.distance_km}
          onCommit={(v) => commit(patchLog(log, { distance_km: v }, new Date().toISOString()))} />
        <input aria-label="Time" inputMode="text" autoComplete="off" value={time}
          placeholder={run?.duration_minutes ? fmtS(run.duration_minutes * 60) : "mm:ss"}
          onFocus={() => { focused.current = true; }}
          onBlur={() => { focused.current = false; setTime(dur ? fmtS(dur) : ""); }}
          onChange={(e) => {
            // The field keeps what is typed (focus guard above); any value that parses is saved,
            // so "23:3" is saved as 23:03 for a moment and then as 23:30.
            const t = e.target.value.trim();
            setTime(e.target.value);
            const sec = t === "" ? null : parseDuration(t);
            if (t === "" || sec !== null) commit(patchLog(log, { duration_seconds: sec }, new Date().toISOString()));
          }} />
      </div>
    </div>
  );
}
