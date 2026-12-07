// 01 workout-lifting: sections, one exercise open (the current one, or the one tapped), done ones folded
// to one line, upcoming ones as one-line previews. Sets grid SET · KG · REPS · COMPLETE (✓); band work has no
// KG column. Only an exercise planned by duration (Air Bike 4:00) keeps the ▶ / ■ set timer.
// Athlete note 2026-12-04: ⇄ in the card's corner replaces the exercise (this workout only); a long press on a row
// (or the open card's name) lifts it to drag it to another place or section. Both wait while a set timer runs,
// because the timer is keyed by the exercise's index.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { dropTarget, LONG_PRESS_MS, pressMoved, type Pt, type SectionBox } from "../../lib/drag";
import { exerciseTitles } from "../../lib/history";
import {
  addExercise, addSet, completeSet, exerciseBlocks, isBand, isTimed, kgPlaceholder, moveExercise, removeExercise, removeSet,
  replaceExercise, undoSet, updateSet,
} from "../../lib/logs";
import type { LastIndex, LogExercise, Section, SessionLog } from "../../lib/types";
import {
  currentExercise, currentSet, doneSummary, lastLine, nextAfterSet, plannedMeta, sectionStats, setLabel, targetLine,
} from "../../lib/workout";
import { earlierSets, isPr, priorSets } from "../../lib/pr";
import { useApp } from "../../state/AppState";
import { useTimers } from "../../state/Timers";
import { Icon } from "../Icon";
import { NumInput } from "../ui";
import { AddForm, CoachNote, CompleteButton, ConfirmSheet, SectionHead, Sheet2, TimerButton, Title, type TimerState } from "./parts";

const nowIso = () => new Date().toISOString();
const setKey = (id: string, ei: number, si: number) => `s:${id}:${ei}:${si}`;

/** Press handlers that lift a row after a still long press (see useDrag). */
type Press = (ei: number) => { onPointerDown: (ev: RPointerEvent) => void; onContextMenu: (ev: { preventDefault: () => void }) => void };

function ExerciseCard({ log, ei, last, commit, onUndo, onRemove, onReplace, press, locked }: {
  log: SessionLog; ei: number; last: LastIndex; commit: (l: SessionLog) => void; onUndo: (si: number) => void; onRemove: () => void;
  onReplace: () => void; press: Press; locked: boolean;
}) {
  const { sw, startSw, stopSw, startRest } = useTimers();
  const e = log.payload.exercises![ei];
  const { logs } = useApp();
  const history = useMemo(() => priorSets(logs, e.template_id, log.id), [logs, e.template_id, log.id]);
  const runningSi = e.sets.findIndex((_, si) => sw?.key === setKey(log.id, ei, si));
  const cur = runningSi >= 0 ? runningSi : currentSet(e);
  const band = isBand(e), timed = isTimed(e);
  const prev = lastLine(e.template_id ? last[e.template_id] : undefined, band);
  const note = e.target?.notes ?? e.notes;

  const done = (si: number, seconds: number | null) => {
    const r = completeSet(log, ei, si, nowIso(), seconds);
    commit(r.log);
    startRest(r.rest, nextAfterSet(r.log, ei));
  };
  const tap = (si: number) => {
    if (si === runningSi) done(si, stopSw());
    else if (e.sets[si].done) onUndo(si);
    else if (timed) startSw(setKey(log.id, ei, si));
    else done(si, null);
  };

  return (
    <div className="ex-card" data-ei={ei}>
      <CoachNote note={note} actions={!locked && e.sets.some((x) => !x.done) && (
        <button className="info-btn" aria-label={`Replace ${e.title}`} onClick={onReplace}>
          <Icon name="swap" size={20} color="var(--text-2)" />
        </button>
      )}>
        <h3 className="ex-name" {...press(ei)}><Title title={e.title} /></h3>
        <span className="ex-target">{targetLine(e)}</span>
        {prev && <span className="ex-last">{prev}</span>}
      </CoachNote>
      <div className={`sgrid ${band ? "band" : ""}`}>
        <span className="h">SET</span>{!band && <span className="h">KG</span>}<span className="h">REPS</span>
        <span className="h">{timed ? "TIME" : "COMPLETE"}</span>
        {e.sets.map((x, si) => {
          const lab = setLabel(e, si);
          const name = `${e.title} ${lab === "W" ? "warm-up set" : `set ${lab}`}`;
          const st: TimerState = si === runningSi ? "running" : x.done ? "done" : si === cur ? "ready" : "idle";
          const look = si === cur ? "cur" : x.done ? "done" : "";
          return (
            <div key={si} style={{ display: "contents" }}>
              <span className={`n ${si === cur ? "cur" : ""}`}>{lab}{!band && !timed && isPr(x, history, earlierSets(e.sets, si)) && <b className="pr" aria-label="New personal record">PR</b>}</span>
              {!band && <NumInput label={`${name} kg`} className={`sin ${look}`} value={x.weight_kg} placeholder={kgPlaceholder(x)}
                onCommit={(v) => commit(updateSet(log, ei, si, { weight_kg: v }, nowIso()))} />}
              <NumInput label={`${name} reps`} className={`sin ${look}`} decimal={false} value={x.reps} placeholder={x.ph?.reps}
                onCommit={(v) => commit(updateSet(log, ei, si, { reps: v }, nowIso()))} />
              {timed ? <TimerButton state={st} seconds={x.duration_seconds} label={name} onTap={() => tap(si)} />
                : <CompleteButton done={x.done} current={si === cur} label={name} onTap={() => tap(si)} />}
            </div>
          );
        })}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="dashed" style={{ flex: 1 }} onClick={() => commit(addSet(log, ei, nowIso()))}>+ Add set</button>
        <button className="dashed" disabled={!e.sets.length} aria-label={`Remove the last set of ${e.title}`}
          onClick={() => commit(removeSet(log, ei, nowIso()))}>− Set</button>
        <button className="dashed" aria-label={`Remove ${e.title}`} onClick={onRemove}>✕</button>
      </div>
    </div>
  );
}

function Row({ e, ei, onOpen, press, lifted }: { e: LogExercise; ei: number; onOpen: () => void; press?: Press; lifted?: boolean }) {
  const done = e.sets.length > 0 && e.sets.every((s) => s.done);
  const started = e.sets.some((s) => s.done);
  const p = { "data-ei": ei, ...(press ? press(ei) : {}) };
  if (done || started)
    return (
      <button className={`wrow done ${lifted ? "lifted" : ""}`} onClick={onOpen} {...p}>
        <span><span className="nm"><Title title={e.title} /></span> · {doneSummary(e)}</span>
        {done && <Icon name="check" size={18} color="var(--accent)" label="Done" />}
      </button>
    );
  return (
    <button className={`wrow next ${lifted ? "lifted" : ""}`} onClick={onOpen} {...p}>
      <span className="nm"><Title title={e.title} /></span><span className="meta">{plannedMeta(e)}</span>
    </button>
  );
}

interface Drag { from: number; y: number; section: Section; pos: number; line: number }

/** Long press (finger still LONG_PRESS_MS) lifts a row; it follows the finger, a yellow line shows the drop place
 *  and the release drops it there. Touch events carry the drag on iOS (pointer events may be cancelled once the
 *  page would scroll); scrolling is blocked only while a row is lifted. */
function useDrag(root: React.RefObject<HTMLDivElement | null>, enabled: boolean, onDrop: (from: number, section: Section, pos: number) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const swallowClick = useRef(false);
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;

  const measure = (from: number, y: number): Drag => {
    const secs = [...(root.current?.querySelectorAll<HTMLElement>("[data-sec]") ?? [])].map((el) => {
      const rows = [...el.querySelectorAll<HTMLElement>("[data-ei]")].filter((r) => Number(r.dataset.ei) !== from)
        .map((r) => r.getBoundingClientRect());
      const head = el.firstElementChild?.getBoundingClientRect();
      return { box: { section: el.dataset.sec as Section, top: el.getBoundingClientRect().top, mids: rows.map((r) => r.top + r.height / 2) } as SectionBox,
        rows, headBottom: head?.bottom ?? el.getBoundingClientRect().top };
    });
    const t = dropTarget(secs.map((x) => x.box), y);
    const sec = secs.find((x) => x.box.section === t.section)!;
    const line = t.pos < sec.rows.length ? sec.rows[t.pos].top - 5 : sec.rows.length ? sec.rows[sec.rows.length - 1].bottom + 5 : sec.headBottom + 5;
    return { from, y, ...t, line };
  };

  // The open card folds to a row when the drag starts: measure again once that layout is on screen.
  const lifted = drag?.from;
  useLayoutEffect(() => { if (lifted != null) setDrag((d) => (d ? measure(d.from, d.y) : d)); }, [lifted]); // eslint-disable-line react-hooks/exhaustive-deps

  // Near the top / bottom edge the page scrolls by itself so a row can travel the whole session.
  useEffect(() => {
    if (lifted == null) return;
    let raf = 0;
    const tick = () => {
      const d = dragRef.current;
      const edge = 110;
      const dy = !d ? 0 : d.y < edge ? -10 : d.y > window.innerHeight - edge ? 10 : 0;
      if (d && dy) {
        scrollParent(root.current).scrollBy(0, dy);
        setDrag(measure(d.from, d.y));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [lifted]); // eslint-disable-line react-hooks/exhaustive-deps

  const press: Press = (ei) => ({
    onContextMenu: (ev) => ev.preventDefault(),
    onPointerDown: (ev) => {
      if (!enabled || (ev.pointerType === "mouse" && ev.button !== 0)) return;
      const start: Pt = { x: ev.clientX, y: ev.clientY };
      let at = start, up = false;
      const timer = window.setTimeout(() => {
        up = true;
        swallowClick.current = true;
        navigator.vibrate?.(15);
        setDrag(measure(ei, at.y));
      }, LONG_PRESS_MS);
      const follow = (p: Pt) => {
        at = p;
        if (!up) { if (pressMoved(start, p)) stop(); return; }
        setDrag(measure(ei, p.y));
      };
      const onPMove = (e: PointerEvent) => follow({ x: e.clientX, y: e.clientY });
      const onTMove = (e: TouchEvent) => {
        if (up) e.preventDefault();
        const t = e.touches[0];
        if (t) follow({ x: t.clientX, y: t.clientY });
      };
      const finish = (e?: Event) => {
        const was = up;
        if (was) e?.preventDefault(); // no click on the row after a drop
        stop();
        if (!was) return;
        const d = measure(ei, at.y);
        setDrag(null);
        dropRef.current(ei, d.section, d.pos);
        window.setTimeout(() => { swallowClick.current = false; }, 400);
      };
      const onPCancel = () => { if (!up) stop(); }; // iOS may cancel the pointer stream; touch events go on
      const onTCancel = () => { stop(); setDrag(null); swallowClick.current = false; };
      function stop() {
        window.clearTimeout(timer);
        window.removeEventListener("pointermove", onPMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", onPCancel);
        document.removeEventListener("touchmove", onTMove);
        document.removeEventListener("touchend", finish);
        document.removeEventListener("touchcancel", onTCancel);
      }
      window.addEventListener("pointermove", onPMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", onPCancel);
      document.addEventListener("touchmove", onTMove, { passive: false });
      document.addEventListener("touchend", finish, { passive: false });
      document.addEventListener("touchcancel", onTCancel);
    },
  });

  /** A row's click right after a drop is part of the drag, not a tap. */
  const tapped = () => {
    if (!swallowClick.current) return true;
    swallowClick.current = false;
    return false;
  };
  return { drag, press, tapped };
}

function scrollParent(el: HTMLElement | null): { scrollBy: (x: number, y: number) => void } {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return window;
}

/** ⇄ sheet: a new name (same suggestions as "+ Add exercise") for the exercise. */
function ReplaceSheet({ e, onClose, onReplace }: { e: LogExercise | null; onClose: () => void; onReplace: (name: string) => void }) {
  const [name, setName] = useState("");
  useEffect(() => setName(""), [e]);
  const started = !!e?.sets.some((x) => x.done);
  return (
    <Sheet2 open={!!e} onClose={onClose} label="Replace exercise">
      <div className="sh-head">
        <h2 className="sh-title">Replace exercise</h2>
        <span className="sh-sub">
          {e?.title}: {started ? "your done sets stay with it, the new exercise takes the rest." : "the new exercise takes its place."} Only
          this workout changes, not the plan.
        </span>
      </div>
      <form style={{ display: "contents" }} onSubmit={(ev) => { ev.preventDefault(); if (name.trim()) onReplace(name); }}>
        <label style={{ display: "flex" }}>
          <span className="sr">New exercise</span>
          <input className="sh-input" list="exlist" autoFocus value={name} placeholder="Name" onChange={(ev) => setName(ev.target.value)} />
        </label>
        <div className="sh-btns">
          <button type="button" className="btn-2" onClick={onClose}>CANCEL</button>
          <button type="submit" className="btn-1" disabled={!name.trim()}>REPLACE</button>
        </div>
      </form>
    </Sheet2>
  );
}

export default function LiftingWorkout({ log, last, commit }: { log: SessionLog; last: LastIndex; commit: (l: SessionLog) => void }) {
  const cur = currentExercise(log);
  const count = log.payload.exercises?.length ?? 0;
  // One exercise open: the one tapped, else the current one. Back to the current one when it moves on.
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [cur, count]);
  const open = picked ?? cur;
  const [undo, setUndo] = useState<{ ei: number; si: number } | null>(null);
  const [remove, setRemove] = useState<number | null>(null);
  const [replace, setReplace] = useState<number | null>(null);
  const { sw } = useTimers();
  const locked = !!sw?.key.startsWith(`s:${log.id}:`); // a set timer runs: indices must not move
  const logRef = useRef(log);
  logRef.current = log;
  const root = useRef<HTMLDivElement>(null);
  const { drag, press, tapped } = useDrag(root, !locked, (from, section, pos) => {
    const moved = moveExercise(logRef.current, from, section, pos, nowIso());
    if (moved !== logRef.current) { commit(moved); setPicked(null); }
  });
  const dragged = drag ? log.payload.exercises?.[drag.from] : undefined;

  return (
    <div ref={root} style={{ display: "contents" }}>
      <datalist id="exlist">{exerciseTitles(last).map((t) => <option key={t} value={t} />)}</datalist>
      {exerciseBlocks(log).map((b) => {
        const st = sectionStats(log, b.items.map((x) => x.ei));
        return (
          <section className="sec" key={b.section} aria-label={b.label} data-sec={b.section}>
            <SectionHead title={b.label} count={st.total ? `${st.done} / ${st.total}` : undefined} />
            {b.items.map(({ e, ei }) => ei === open && !drag
              ? <ExerciseCard key={`${ei}-${e.title}`} log={log} ei={ei} last={last} commit={commit} onUndo={(si) => setUndo({ ei, si })}
                onRemove={() => setRemove(ei)} onReplace={() => setReplace(ei)} press={press} locked={locked} />
              : <Row key={`${ei}-${e.title}`} e={e} ei={ei} press={press} lifted={drag?.from === ei}
                onOpen={() => { if (tapped()) setPicked(ei); }} />)}
            <AddForm text="+ Add exercise" label={`Exercise name (${b.section})`} list="exlist"
              onAdd={(t) => commit(addExercise(log, t, last, nowIso(), b.section))} />
          </section>
        );
      })}
      {drag && dragged && (
        <>
          <div className="drop-line" style={{ position: "fixed", left: 16, right: 16, top: drag.line, margin: 0, zIndex: 41 }} aria-hidden="true" />
          <div className="wrow next drag-ghost" style={{ top: drag.y }} role="status" aria-label={`Moving ${dragged.title}`}>
            <span className="nm"><Title title={dragged.title} /></span>
          </div>
        </>
      )}
      <ReplaceSheet e={replace != null ? log.payload.exercises?.[replace] ?? null : null} onClose={() => setReplace(null)}
        onReplace={(name) => { if (replace != null) commit(replaceExercise(log, replace, name, last, nowIso())); setReplace(null); }} />
      <ConfirmSheet open={!!undo} title="Undo this set?"
        sub={undo && isTimed(log.payload.exercises![undo.ei]) ? "It goes back to ▶ and its time is cleared. What you typed stays."
          : "It goes back to not done. What you typed stays."}
        no="KEEP" yes="UNDO SET" onNo={() => setUndo(null)}
        onYes={() => { if (undo) commit(undoSet(log, undo.ei, undo.si, nowIso())); setUndo(null); }} />
      <ConfirmSheet open={remove != null} title="Remove this exercise?"
        sub={`${remove != null ? log.payload.exercises?.[remove]?.title ?? "It" : "It"} and its sets are taken out of this session.`}
        no="KEEP" yes="REMOVE" onNo={() => setRemove(null)}
        onYes={() => { if (remove != null) commit(removeExercise(log, remove, nowIso())); setRemove(null); }} />
    </div>
  );
}
