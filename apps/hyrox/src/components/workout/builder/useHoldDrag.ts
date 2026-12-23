// Hold and drag a row of a list (blocks, or the exercises of one block), as the lifting screen does: a finger still
// for LONG_PRESS_MS lifts the row; moving more than a few px first is a scroll. Touch events carry the drag on iOS;
// scrolling is blocked only while a row is lifted, and the page scrolls by itself near the top / bottom edge.
// Rows are the elements with data-drag="<group>" and data-di="<index>" under root.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent, type RefObject } from "react";
import { LONG_PRESS_MS, pressMoved, type Pt } from "../../../lib/drag";

export interface HoldDrag { group: string; from: number; y: number; to: number }

function scrollParent(el: HTMLElement | null): { scrollBy: (x: number, y: number) => void } {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return window;
}

export function useHoldDrag(root: RefObject<HTMLElement | null>, onDrop: (group: string, from: number, to: number) => void) {
  const [drag, setDrag] = useState<HoldDrag | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;
  const swallowClick = useRef(false);

  /** Where a drop at height y lands: the number of the other rows whose middle is above the finger. */
  const measure = (group: string, from: number, y: number): HoldDrag => {
    const rows = [...(root.current?.querySelectorAll<HTMLElement>(`[data-drag="${group}"]`) ?? [])]
      .filter((el) => Number(el.dataset.di) !== from).map((el) => el.getBoundingClientRect());
    return { group, from, y, to: rows.filter((r) => r.top + r.height / 2 < y).length };
  };

  const lifted = drag ? `${drag.group}:${drag.from}` : null;
  // Blocks fold when one is lifted: measure again once that layout is on screen.
  useLayoutEffect(() => { if (lifted != null) setDrag((d) => (d ? measure(d.group, d.from, d.y) : d)); }, [lifted]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (lifted == null) return;
    let raf = 0;
    const tick = () => {
      const d = dragRef.current;
      const edge = 110;
      const dy = !d ? 0 : d.y < edge ? -10 : d.y > window.innerHeight - edge ? 10 : 0;
      if (d && dy) {
        scrollParent(root.current).scrollBy(0, dy);
        setDrag(measure(d.group, d.from, d.y));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [lifted]); // eslint-disable-line react-hooks/exhaustive-deps

  const press = (group: string, from: number) => ({
    onContextMenu: (ev: { preventDefault: () => void }) => ev.preventDefault(),
    onPointerDown: (ev: RPointerEvent) => {
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
      if ((ev.target as HTMLElement).closest("button[data-nodrag], input, select")) return;
      const start: Pt = { x: ev.clientX, y: ev.clientY };
      let at = start, up = false;
      const timer = window.setTimeout(() => {
        up = true;
        swallowClick.current = true;
        navigator.vibrate?.(10);
        setDrag(measure(group, from, at.y));
      }, LONG_PRESS_MS);
      const follow = (p: Pt) => {
        at = p;
        if (!up) { if (pressMoved(start, p)) stop(); return; }
        setDrag(measure(group, from, p.y));
      };
      const onPMove = (e: PointerEvent) => follow({ x: e.clientX, y: e.clientY });
      const onTMove = (e: TouchEvent) => {
        if (up) e.preventDefault();
        const t = e.touches[0];
        if (t) follow({ x: t.clientX, y: t.clientY });
      };
      const finish = (e?: Event) => {
        const was = up;
        if (was) e?.preventDefault();
        stop();
        if (!was) return;
        const d = dragRef.current ?? measure(group, from, at.y);
        setDrag(null);
        dropRef.current(group, from, d.to);
        window.setTimeout(() => { swallowClick.current = false; }, 400);
      };
      const onPCancel = () => { if (!up) stop(); };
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

  /** A tap right after a drop is part of the drag, not a tap. */
  const tapped = () => {
    if (!swallowClick.current) return true;
    swallowClick.current = false;
    return false;
  };
  return { drag, press, tapped };
}
