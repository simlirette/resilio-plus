// HYROX session builder (docs/design/hyrox-ui/session-builder, screens 01-05): the session name, "5 blocks · about
// 44 min", block cards (several can be open), the rest between two blocks, + ADD BLOCK. Amounts are typed on the
// screen as sets (Hevy style); rounds and rests are picked on wheels; blocks and exercises move by hold and drag.
// Every change is saved as it is made (the top bar's Cancel puts back the session as it was when opened).
import { useMemo, useRef, useState } from "react";
import type { BankRow } from "../../lib/bank";
import {
  addBlock, addBlockItem, blockMinutes, blocksOf, exercisesOf, itemUnit, removeBlock, removeBlockItem, sessionMinutes, setBlockRounds,
  updateBlock, updateBlockItem, withBlocks, type ExerciseView,
} from "../../lib/blocks";
import { blockSummary, clearLadder, ladderOf, moveBlock, moveExercise, removeSet, replaceExercise, setLadder, setRestBetweenSets } from "../../lib/builder";
import { fmtS, parseDuration } from "../../lib/dates";
import type { HyroxBlock, LastIndex, SessionLog } from "../../lib/types";
import { Icon } from "../Icon";
import BlockCard, { BlockHeader } from "./builder/BlockCard";
import ExerciseMenu from "./builder/ExerciseMenu";
import { useHoldDrag } from "./builder/useHoldDrag";
import { RestSheet, RoundsSheet, restText } from "./builder/Wheel";
import ExercisePicker from "./ExercisePicker";
import { ConfirmSheet, Sheet2 } from "./parts";

const nowIso = () => new Date().toISOString();
const newId = () => `b_${crypto.randomUUID().slice(0, 8)}`;

/** "1:30" → 90 s; a plain number is seconds ("40" → 0:40); "" → null. */
const secs = (t: string): number | null => {
  const v = t.trim();
  if (!v) return null;
  return /^\d+$/.test(v) ? Number(v) : parseDuration(v);
};
const mmss = (s: number | null | undefined) => (s ? fmtS(s) : "");

/** A text box that commits on blur / Enter. */
function TextIn({ label, value, placeholder, className = "bk-in", onCommit }: {
  label: string; value: string; placeholder?: string; className?: string; onCommit: (v: string) => void;
}) {
  const [t, setT] = useState<string | null>(null);
  return (
    <input className={className} aria-label={label} placeholder={placeholder} inputMode="text" autoComplete="off" value={t ?? value}
      onFocus={() => setT(value)} onChange={(e) => setT(e.target.value)}
      onBlur={() => { if (t != null && t !== value) onCommit(t); setT(null); }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}

/** Live screen: "10 rounds · No rest after each round", "3 rounds · Rest 2:00 after each round · EMOM every 1:00". */
export function blockLine(b: HyroxBlock): string {
  return [`${b.rounds} round${b.rounds === 1 ? "" : "s"}`, b.rest_seconds ? `Rest ${fmtS(b.rest_seconds)} after each round` : "No rest after each round",
    b.type === "emom" ? `EMOM every ${fmtS(b.interval_seconds ?? 60)}` : b.type === "amrap" ? `AMRAP${b.cap_seconds ? ` ${fmtS(b.cap_seconds)}` : ""}` : ""]
    .filter(Boolean).join(" · ");
}

/** Live screen: numbered block header "3  Bike Conditioning  Optional   27 min". */
export function BlockHead({ n, b, min }: { n: number; b: HyroxBlock; min: number | null }) {
  return (
    <div className="bk2-head">
      <span className="num">{n}</span>
      <span className="nm">{b.name}</span>
      {b.optional && <span className="opt">Optional</span>}
      {min != null && <span className="min">{min} min</span>}
    </div>
  );
}

type RestKind = "sets" | "exercises" | "rounds" | "blocks";
const REST_TITLE: Record<RestKind, string> = {
  sets: "Rest between sets", exercises: "Rest between exercises", rounds: "Rest between rounds", blocks: "Rest between blocks",
};

export default function BlockEditor({ log, bank, last, commit }: {
  log: SessionLog; bank: BankRow[]; last: LastIndex; commit: (l: SessionLog) => void;
}) {
  const c = useMemo(() => withBlocks(log), [log]); // exercises have their ids before the first edit
  const views = blocksOf(c);
  const [open, setOpen] = useState<Set<string>>(() => new Set(views.filter((v) => !v.block.optional).map((v) => v.block.id)));
  const [rounds, setRounds] = useState<string | null>(null);
  const [rest, setRest] = useState<{ kind: RestKind; id: string; ex?: string } | null>(null);
  const [menu, setMenu] = useState<{ id: string; ex: string } | null>(null);
  const [note, setNote] = useState<{ id: string; ex: string } | null>(null);
  const [blockSheet, setBlockSheet] = useState<string | null>(null);
  const [picker, setPicker] = useState<{ id: string; ex?: string } | null>(null);
  const [dropSet, setDropSet] = useState<{ id: string; ex: string; k: number } | null>(null);
  const logRef = useRef(log);
  logRef.current = log;
  const root = useRef<HTMLDivElement>(null);
  const { drag, press, tapped } = useHoldDrag(root, (group, from, to) => {
    const l = logRef.current;
    const moved = group === "blocks" ? moveBlock(l, from, to, nowIso()) : moveExercise(l, group.slice(3), from, to, nowIso());
    if (moved !== l) commit(moved);
  });
  const folded = drag?.group === "blocks";

  const kinds = useMemo(() => new Map(bank.map((r) => [r.id, r.kind as string])), [bank]);
  const kindOf = (id: string | null | undefined) => (id ? kinds.get(id) ?? null : null);
  const blockOf = (id: string | undefined) => views.find((v) => v.block.id === id)?.block;
  const exOf = (id: string, ex: string): ExerciseView | undefined => exercisesOf(c, id).find((e) => e.ex_id === ex);
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const total = sessionMinutes(c);
  const now = nowIso;

  // Sheets
  const rb = blockOf(rounds ?? undefined);
  const restB = blockOf(rest?.id);
  const restEx = rest?.ex ? exOf(rest.id, rest.ex) : undefined;
  const restNext = rest?.kind === "blocks" ? views[views.findIndex((v) => v.block.id === rest.id) + 1]?.block : undefined;
  const restValue = !rest || !restB ? 0 : rest.kind === "sets" ? restEx?.sets[0].rest_seconds ?? 0
    : rest.kind === "exercises" ? restB.rest_between_exercises_seconds ?? 0 : rest.kind === "rounds" ? restB.rest_seconds : restB.rest_after_seconds ?? 0;
  const restSub = !rest || !restB ? "" : rest.kind === "sets" ? `${restEx?.sets[0].label ?? ""} · after each set but the last`
    : rest.kind === "exercises" ? `${restB.name} · after each exercise's last set`
    : rest.kind === "rounds" ? `${restB.name} · after each round but the last` : `After ${restB.name}${restNext ? `, before ${restNext.name}` : ""}`;
  const menuB = blockOf(menu?.id);
  const menuEx = menu ? exOf(menu.id, menu.ex) : undefined;
  const menuLad = menu ? ladderOf(c, menu.id) : null;
  const menuIsLadder = !!menuEx && menuLad?.ex_id === menuEx.ex_id;
  const noteEx = note ? exOf(note.id, note.ex) : undefined;
  const eb = blockOf(blockSheet ?? undefined);

  return (
    <div ref={root} className="sb" data-folded={folded || undefined}>
      <div className="sb-title">
        <label className="sb-name">
          <TextIn label="Session name" className="" value={log.title} placeholder="Session name"
            onCommit={(v) => { if (v.trim() && v.trim() !== log.title) commit({ ...log, title: v.trim(), updated_at: now() }); }} />
          <Icon name="pencil" size={18} color="var(--text-3)" />
        </label>
        <span className="sb-total">{views.length} block{views.length === 1 ? "" : "s"}{total != null ? ` · about ${total} min` : ""}</span>
      </div>

      {views.map((v, i) => {
        const b = v.block;
        const lifted = folded && drag!.from === i;
        const others = views.filter((_, j) => !(folded && drag!.from === j));
        const at = others.indexOf(v);
        return (
          <div key={b.id} className="sb-slot">
            {folded && !lifted && drag!.to === at && <div className="sb-gap" aria-hidden="true" />}
            {!lifted && (
              <div data-drag="blocks" data-di={i}>
                <BlockCard log={log} view={v} n={i + 1} open={open.has(b.id)} folded={folded} summary={blockSummary(c, b.id)}
                  min={blockMinutes(c, b.id)} ladder={ladderOf(c, b.id)} exercises={exercisesOf(c, b.id)} kindOf={kindOf} commit={commit}
                  drag={drag} grip={press} tapped={tapped}
                  onToggle={() => toggle(b.id)} onRounds={() => setRounds(b.id)} onType={() => setBlockSheet(b.id)}
                  onRest={(kind) => setRest({ kind, id: b.id })} onAdd={() => setPicker({ id: b.id })}
                  exAct={(ex) => ({
                    onMenu: () => setMenu({ id: b.id, ex: ex.ex_id }), onRestSets: () => setRest({ kind: "sets", id: b.id, ex: ex.ex_id }),
                    onNote: () => setNote({ id: b.id, ex: ex.ex_id }), onRemoveSet: (k) => setDropSet({ id: b.id, ex: ex.ex_id, k }),
                  })} />
              </div>
            )}
            {folded && i === views.length - 1 && drag!.to >= others.length && <div className="sb-gap" aria-hidden="true" />}
            {!folded && i < views.length - 1 && (
              <button className="sb-between" aria-label={`Rest between blocks after ${b.name}: ${restText(b.rest_after_seconds)}`}
                onClick={() => setRest({ kind: "blocks", id: b.id })}>
                <span className="tick" /><span className="pill"><Icon name="watch" size={14} color="var(--text-3)" />Rest between blocks <b>{restText(b.rest_after_seconds)}</b></span><span className="tick" />
              </button>
            )}
          </div>
        );
      })}
      {folded && views[drag!.from] && (
        <div className="sb-ghost" style={{ top: drag!.y - 32 }} role="status" aria-label={`Moving ${views[drag!.from].block.name}`}>
          <BlockHeader n={drag!.from + 1} name={views[drag!.from].block.name} optional={views[drag!.from].block.optional}
            summary={blockSummary(c, views[drag!.from].block.id)} min={blockMinutes(c, views[drag!.from].block.id)} />
        </div>
      )}

      <button className="sb-addblock" onClick={() => {
        const id = newId();
        commit(addBlock(log, id, now()));
        setOpen((s) => new Set(s).add(id));
      }}>+ ADD BLOCK</button>

      <RoundsSheet open={!!rb} block={rb?.name ?? ""} value={rb?.rounds ?? 1} onClose={() => setRounds(null)}
        onDone={(n) => { if (rb) commit(setBlockRounds(log, rb.id, n, now())); setRounds(null); }} />

      <RestSheet open={!!rest && !!restB} title={rest ? REST_TITLE[rest.kind] : ""} sub={restSub} value={restValue} onClose={() => setRest(null)}
        onDone={(s) => {
          if (rest && restB) {
            if (rest.kind === "sets" && rest.ex) commit(setRestBetweenSets(log, restB.id, rest.ex, s, now()));
            else commit(updateBlock(log, restB.id, rest.kind === "exercises" ? { rest_between_exercises_seconds: s }
              : rest.kind === "rounds" ? { rest_seconds: s } : { rest_after_seconds: s }, now()));
          }
          setRest(null);
        }} />

      <ExerciseMenu open={!!menuEx && !!menuB} name={menuEx?.sets[0].label ?? ""}
        sub={menuB ? `${menuB.name} · ${menuB.rounds} round${menuB.rounds === 1 ? "" : "s"}` : ""}
        ladder={menuEx && itemUnit(menuEx.sets[0], true) === "reps" ? { on: menuIsLadder, blocked: !!menuLad && !menuIsLadder } : null}
        rest={menuEx && !menuIsLadder ? menuEx.sets[0].rest_seconds : null}
        hasNote={!!menuEx?.sets[0].target_text}
        onClose={() => setMenu(null)}
        onLadder={(on) => {
          if (!menu) return;
          if (!on) commit(clearLadder(log, menu.id, menu.ex, now()));
          else {
            const per = c.payload.items!.filter((x) => x.ex_id === menu.ex && (x.set ?? 1) === 1).map((x) => x.reps ?? x.ph.reps ?? null);
            commit(setLadder(log, menu.id, menu.ex, per.length ? per : [null], now()));
          }
        }}
        onNote={() => { if (menu) setNote(menu); setMenu(null); }}
        onRest={() => { if (menu) setRest({ kind: "sets", ...menu }); setMenu(null); }}
        onReplace={() => { if (menu) setPicker(menu); setMenu(null); }}
        onRemove={() => { if (menu) commit(removeBlockItem(log, menu.id, menu.ex, now())); setMenu(null); }} />

      <Sheet2 open={!!noteEx} onClose={() => setNote(null)} label="Note" tight>
        {noteEx && note && (
          <>
            <div className="sh-head"><h2 className="sh-title">Note</h2><span className="sh-sub">{noteEx.sets[0].label}</span></div>
            <TextIn label="Note" value={noteEx.sets[0].target_text} placeholder={'RPE 7, @2k+10", Pro weight'}
              onCommit={(v) => commit(updateBlockItem(log, note.id, note.ex, { target_text: v.trim() }, now()))} />
            <div className="sh-btns"><button className="btn-1" onClick={() => setNote(null)}>DONE</button></div>
          </>
        )}
      </Sheet2>

      <ConfirmSheet open={!!dropSet} title={`Remove set ${dropSet?.k ?? ""}?`} sub="It goes from every round of the block."
        no="KEEP" yes="REMOVE" onNo={() => setDropSet(null)}
        onYes={() => { if (dropSet) commit(removeSet(log, dropSet.id, dropSet.ex, dropSet.k, now())); setDropSet(null); }} />

      <ExercisePicker open={picker != null} title={picker?.ex ? "Replace exercise" : "Add exercise"}
        inputLabel={picker?.ex ? "New exercise" : "Exercise name (block)"} action={picker?.ex ? "REPLACE" : "ADD"} bank={bank} last={last}
        onClose={() => setPicker(null)}
        onPick={(p) => {
          if (picker?.ex) commit(replaceExercise(log, picker.id, picker.ex, p, now()));
          else if (picker) commit(addBlockItem(log, picker.id, p, now()));
          setPicker(null);
        }} />

      <Sheet2 open={!!eb} onClose={() => setBlockSheet(null)} label="Edit block">
        {eb && (
          <>
            <div className="sh-head"><h2 className="sh-title">Block</h2></div>
            <TextIn label="Block name" value={eb.name} placeholder="e.g. Bike Conditioning"
              onCommit={(v) => commit(updateBlock(log, eb.id, { name: v.trim() || eb.name }, now()))} />
            <label className="toggle"><input type="checkbox" checked={eb.optional}
              onChange={(e) => commit(updateBlock(log, eb.id, { optional: e.target.checked }, now()))} /> Optional (warm-up, cool-down)</label>
            <div className="seg bk-type" role="group" aria-label="Block type">
              {(["normal", "emom", "amrap"] as const).map((t) => (
                <button key={t} aria-pressed={eb.type === t} onClick={() => commit(updateBlock(log, eb.id, { type: t }, now()))}>{t.toUpperCase()}</button>
              ))}
            </div>
            {eb.type === "emom" && <label className="bk-row"><span>EVERY</span>
              <TextIn label="EMOM interval" value={mmss(eb.interval_seconds ?? 60)} placeholder="1:00"
                onCommit={(v) => commit(updateBlock(log, eb.id, { interval_seconds: secs(v) ?? 60 }, now()))} /></label>}
            {eb.type === "amrap" && <label className="bk-row"><span>TIME CAP</span>
              <TextIn label="AMRAP time cap" value={mmss(eb.cap_seconds)} placeholder="10:00"
                onCommit={(v) => commit(updateBlock(log, eb.id, { cap_seconds: secs(v) }, now()))} /></label>}
            <div className="sh-btns">
              <button className="btn-2" onClick={() => { commit(removeBlock(log, eb.id, now())); setBlockSheet(null); }}>REMOVE BLOCK</button>
              <button className="btn-1" onClick={() => setBlockSheet(null)}>DONE</button>
            </div>
          </>
        )}
      </Sheet2>
    </div>
  );
}
