// Today's scores card (scores handoff 01): Recovery, Sleep, Fitness rings, then the readiness title and line.
// A missing score shows "—" on the empty track and still opens its window. Rings are --text: yellow stays "what to do now".
import { useState } from "react";
import { ringDash, type TodayScores } from "../lib/todayscores";
import { FitnessWindow, RecoveryWindow, SleepWindow } from "./ScoreWindows";

type Which = "recovery" | "sleep" | "fitness";
const R = 40;

function Ring({ name, score, onOpen }: { name: string; score: number | null; onOpen: () => void }) {
  const dash = ringDash(score, R);
  return (
    <button className="sc-ring" onClick={onOpen}
      aria-label={`${name} ${score === null ? "no score" : `${score} out of 100`}. Open details`}>
      <span className="g">
        <svg width="92" height="92" viewBox="0 0 92 92" aria-hidden="true">
          <circle cx="46" cy="46" r={R} fill="none" stroke="var(--line)" strokeWidth="8" />
          {dash && <circle cx="46" cy="46" r={R} fill="none" stroke="var(--text)" strokeWidth="8" strokeLinecap="round"
            strokeDasharray={dash} transform="rotate(-90 46 46)" />}
        </svg>
        <span className={`n${score === null ? " none" : ""}`}>{score ?? "—"}</span>
      </span>
      <span className="k">{name.toUpperCase()}</span>
    </button>
  );
}

export default function ScoresCard({ t, today }: { t: TodayScores; today: string }) {
  const [open, setOpen] = useState<Which | null>(null);
  const close = () => setOpen(null);
  return (
    <section className="sc-card" aria-label="How you are today">
      <div className="sc-rings">
        <Ring name="Recovery" score={t.recovery.score} onOpen={() => setOpen("recovery")} />
        <Ring name="Sleep" score={t.sleep.score} onOpen={() => setOpen("sleep")} />
        <Ring name="Fitness" score={t.fitness} onOpen={() => setOpen("fitness")} />
      </div>
      <div className="sc-ready">
        <span className="t">{t.readiness.title}</span>
        <span className="l">{t.readiness.line}</span>
      </div>
      {open === "recovery" && <RecoveryWindow t={t} today={today} onClose={close} />}
      {open === "sleep" && <SleepWindow t={t} onClose={close} />}
      {open === "fitness" && <FitnessWindow t={t} onClose={close} />}
    </section>
  );
}
