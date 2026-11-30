// Browser bits for timers: a tick hook, the rest beep, and the screen wake lock.
import { useEffect, useState } from "react";

/** Re-render every `ms` while `active`; returns Date.now(). */
export function useNow(active: boolean, ms = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return now;
}

let actx: AudioContext | null = null;

/** iOS only plays audio after a user gesture: call from any tap. */
export function unlockAudio() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!actx && AC) actx = new AC();
    if (actx?.state === "suspended") void actx.resume();
  } catch { /* no audio on this device */ }
}

export function beep() {
  try {
    if (!actx) return;
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = 880;
    o.connect(g); g.connect(actx.destination);
    g.gain.setValueAtTime(0.3, actx.currentTime);
    o.start(); o.stop(actx.currentTime + 0.5);
    navigator.vibrate?.(200);
  } catch { /* ignore */ }
}

let lock: WakeLockSentinel | null = null;

export async function keepAwake(on: boolean) {
  try {
    if (on && !lock && "wakeLock" in navigator) {
      lock = await navigator.wakeLock.request("screen");
      lock.addEventListener("release", () => { lock = null; });
    } else if (!on && lock) {
      await lock.release();
      lock = null;
    }
  } catch { /* not supported or denied */ }
}
