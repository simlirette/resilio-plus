// Picker wheels of the session builder (design screens 02 rounds, 03 rest): a scroll-snap list whose middle row is
// the value; a tap on a row picks it. One rest sheet serves the four rests (sets, exercises, rounds, blocks).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { MAX_BLOCK_ROUNDS } from "../../../lib/blocks";
import { fmtS } from "../../../lib/dates";
import { Sheet2 } from "../parts";

const ROW = 44;

function Wheel({ values, value, onChange, label, optionLabel, word, height }: {
  values: number[]; value: number; onChange: (v: number) => void; label: string;
  /** Spoken name of an option ("3 rounds", "30 s"). */
  optionLabel: (v: number) => string;
  /** Word after the selected value ("rounds", "min", "s"). */
  word: (v: number) => string;
  height: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  /** The row a tap or a quick pick is scrolling to: scroll events on the way there are not a choice. */
  const going = useRef<number | null>(null);
  const idx = Math.max(0, values.indexOf(value));
  const pad = (height - ROW) / 2;
  useLayoutEffect(() => { ref.current?.scrollTo({ top: idx * ROW }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = ref.current;
    if (el && Math.round(el.scrollTop / ROW) !== idx) { going.current = idx; el.scrollTo({ top: idx * ROW, behavior: "smooth" }); }
  }, [idx]);
  return (
    <div className="sb-wheel" style={{ height }}>
      <div className="sb-wheel-band" style={{ top: pad }} aria-hidden="true" />
      <div ref={ref} className="sb-wheel-list" role="listbox" aria-label={label} style={{ paddingTop: pad, paddingBottom: pad }}
        onScroll={(e) => {
          const i = Math.min(values.length - 1, Math.max(0, Math.round(e.currentTarget.scrollTop / ROW)));
          if (going.current != null) { if (i === going.current) going.current = null; return; }
          if (values[i] !== value) onChange(values[i]);
        }}
        onTouchStart={() => { going.current = null; }}>
        {values.map((v, i) => {
          const d = Math.min(2, Math.abs(i - idx));
          return (
            <div key={v} role="option" aria-selected={d === 0} aria-label={optionLabel(v)} className={`sb-wheel-row d${d}`} onClick={() => onChange(v)}>
              {v}{d === 0 && <span className="w">{word(v)}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const ROUNDS = Array.from({ length: MAX_BLOCK_ROUNDS }, (_, i) => i + 1);
const roundsWord = (v: number) => (v === 1 ? "round" : "rounds");

/** ROUNDS: "<block> repeats all its exercises this many times"; DONE writes it. */
export function RoundsSheet({ open, block, value, onDone, onClose }: {
  open: boolean; block: string; value: number; onDone: (n: number) => void; onClose: () => void;
}) {
  const [v, setV] = useState(value);
  useEffect(() => { if (open) setV(value); }, [open, value]);
  return (
    <Sheet2 open={open} onClose={onClose} label="Rounds" tight>
      <div className="sh-head"><h2 className="sh-title">Rounds</h2><span className="sh-sub">{block} repeats all its exercises this many times</span></div>
      <Wheel values={ROUNDS} value={v} onChange={setV} label="Number of rounds" optionLabel={(n) => `${n} ${roundsWord(n)}`} word={roundsWord} height={220} />
      <div className="sh-btns">
        <button className="btn-2" onClick={onClose}>CANCEL</button>
        <button className="btn-1" onClick={() => onDone(v)}>DONE</button>
      </div>
    </Sheet2>
  );
}

const QUICK = [0, 30, 60, 90, 120, 180];
const MINS = Array.from({ length: 11 }, (_, i) => i);
const SECS = Array.from({ length: 12 }, (_, i) => i * 5);
/** "None" for no rest, else m:ss. */
export const restText = (s: number | null | undefined) => (s ? fmtS(s) : "None");

/** One rest: quick picks + minutes and seconds wheels; DONE writes it in seconds. */
export function RestSheet({ open, title, sub, value, onDone, onClose }: {
  open: boolean; title: string; sub: string; value: number; onDone: (s: number) => void; onClose: () => void;
}) {
  const [m, setM] = useState(0);
  const [s, setS] = useState(0);
  const set = (v: number) => { setM(Math.min(10, Math.floor(v / 60))); setS(Math.round((v % 60) / 5) * 5 % 60); };
  useEffect(() => { if (open) set(value); }, [open, value]);
  const total = m * 60 + s;
  return (
    <Sheet2 open={open} onClose={onClose} label={title} tight>
      <div className="sh-head"><h2 className="sh-title">{title}</h2><span className="sh-sub">{sub}</span></div>
      <div className="sb-quick" role="group" aria-label="Quick picks">
        {QUICK.map((q) => <button key={q} aria-pressed={total === q} onClick={() => set(q)}>{restText(q)}</button>)}
      </div>
      <div className="sb-wheels">
        <Wheel values={MINS} value={m} onChange={setM} label="Minutes" optionLabel={(n) => `${n} min`} word={() => "min"} height={176} />
        <Wheel values={SECS} value={s} onChange={setS} label="Seconds" optionLabel={(n) => `${n} s`} word={() => "s"} height={176} />
      </div>
      <div className="sh-btns">
        <button className="btn-2" onClick={onClose}>CANCEL</button>
        <button className="btn-1" onClick={() => onDone(total)}>DONE</button>
      </div>
    </Sheet2>
  );
}
