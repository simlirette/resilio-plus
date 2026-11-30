// 14 live workout bar: a session runs and was minimised. Above the tab bar on every tab; tap → back to it.
import type { SessionLog } from "../lib/types";
import { whereText } from "../lib/workout";
import { Icon } from "./Icon";
import { useWorkoutClock } from "./workout/WorkoutScreen";

export default function LiveBar({ log, onOpen }: { log: SessionLog; onOpen: () => void }) {
  const clock = useWorkoutClock(log);
  return (
    <button className="live" onClick={onOpen} aria-label={`Workout in progress: ${whereText(log)}, ${clock.text}. Back to the workout`}>
      <span className="dot10" />
      <span className="col"><span className="k">WORKOUT IN PROGRESS</span><span className="w">{whereText(log)}</span></span>
      <span className="t">{clock.text}</span>
      <Icon name="chevron-up" size={18} color="var(--on-accent)" />
    </button>
  );
}
