// Reorder exercises by long-press + drag (athlete note 2026-12-04 #2). Pure parts, the screen does the DOM.
import type { Section } from "./types";

/** How long a finger must stay still on a row before the row lifts. */
export const LONG_PRESS_MS = 450;
/** More movement than this before the long press = the finger is scrolling. */
const SLOP_PX = 8;

export interface Pt { x: number; y: number }
export const pressMoved = (a: Pt, b: Pt): boolean => Math.hypot(b.x - a.x, b.y - a.y) > SLOP_PX;

/** One section on screen: its top edge and the vertical middle of each row (the dragged row left out). */
export interface SectionBox { section: Section; top: number; mids: number[] }

/** Where a drop at height `y` lands: the last section whose top is above the finger (else the first),
 *  at the number of its rows whose middle is above the finger. */
export function dropTarget(secs: SectionBox[], y: number): { section: Section; pos: number } {
  const box = [...secs].reverse().find((s) => s.top <= y) ?? secs[0];
  return { section: box.section, pos: box.mids.filter((m) => m < y).length };
}
