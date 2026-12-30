// Plan shapes = the coach's session objects as stored in plan_sessions.payload.
// Only the fields the app reads are typed; the rest is kept as-is.

export type Kind = "run" | "strength" | "hyrox";

export interface RunWorkout {
  id: string;
  date: string;
  workout_type: string;
  distance_km: number;
  target_rpe?: number | null;
  pace_range?: string | null;
  hr_range_low?: number | null;
  hr_range_high?: number | null;
  duration_minutes?: number | null;
  notes?: string | null;
  warmup_km?: number | null;
  cooldown_km?: number | null;
  intervals?: RunInterval[] | null;
  key_workout?: boolean | null;
  [k: string]: unknown;
}

export interface RunInterval {
  distance_km?: number | null;
  duration_minutes?: number | null;
  pace?: string | null;
  type?: string | null;
  recovery?: string | null;
}

/** Block of a strength session. The coach will emit it in V2; until then it is inferred. */
export type Section = "warmup" | "main" | "cooldown";

export interface PlannedExercise {
  exercise_template_id: string | null;
  title: string;
  kind?: string | null;
  section?: Section | null;
  sets: number;
  warmup_sets?: number | null;
  rep_range?: [number, number] | null;
  duration_seconds?: number | null;
  target_rir?: number | null;
  load_kg?: number | null;
  rest_seconds?: number | null;
  notes?: string | null;
  [k: string]: unknown;
}

export interface StrengthSession {
  id: string;
  date: string;
  title: string;
  time_of_day?: string | null;
  duration_minutes?: number | null;
  notes?: string | null;
  key_session?: boolean | null;
  exercises: PlannedExercise[];
  [k: string]: unknown;
}

export interface HyroxSegment {
  segment_type: "run" | "station";
  station?: string | null;
  distance_m?: number | null;
  reps?: number | null;
  duration_seconds?: number | null;
  load_kg?: number | null;
  pace_s_per_km?: number | null;
  split_s_per_500m?: number | null;
  damper?: number | null;
  rest_after_seconds?: number | null;
  notes?: string | null;
  [k: string]: unknown;
}

/** Warm-up / cool-down item of a HYROX session (coach V2): timed in the app, no station or load. */
export interface HyroxPrep {
  title: string;
  duration_seconds?: number | null;
  distance_m?: number | null;
  reps?: number | null;
  intensity?: string | null;
  notes?: string | null;
}

export interface HyroxSession {
  id: string;
  date: string;
  title: string;
  time_of_day?: string | null;
  duration_minutes?: number | null;
  rounds?: number | null;
  rest_between_rounds_seconds?: number | null;
  warmup?: HyroxPrep[] | null;
  cooldown?: HyroxPrep[] | null;
  target_rpe?: number | null;
  key_session?: boolean | null;
  segments: HyroxSegment[];
  notes?: string | null;
  [k: string]: unknown;
}

export type PlannedSession = RunWorkout | StrengthSession | HyroxSession;

export interface Phase {
  phase: string;
  start_date: string;
  end_date: string;
  weeks: number;
}

export interface PlanWeek {
  week_number: number;
  phase: string;
  start_date: string;
  end_date: string;
  target_volume_km: number | null;
  is_recovery_week?: boolean;
  notes?: string | null;
  workouts: RunWorkout[];
  strength_sessions: StrengthSession[];
  hyrox_sessions: HyroxSession[];
}

export interface Plan {
  plan_id: string;
  /** `name` and `race_run_pace` come from the coach later (V2); until then the app shows "HYROX" and "—". */
  goal: { type: string; target_date: string; target_time?: string | null; name?: string | null; headline?: string | null; race_run_pace?: string | null };
  phases: Phase[];
  weeks: PlanWeek[];
}

// ---- logs ----

export type LogStatus = "planned" | "in_progress" | "done" | "missed";
export type LogSource = "app" | "hevy" | "strava" | "watch";

/** Hevy field names (weight_kg, reps, duration_seconds, distance_meters) + app extras. */
export interface LogSet {
  type: string; // warmup | normal | failure | dropset (Hevy)
  weight_kg: number | null;
  reps: number | null;
  duration_seconds: number | null;
  distance_meters: number | null;
  done: boolean;
  /** Suggested values shown as placeholders; filled in when the set is ticked empty. */
  ph?: { weight_kg: number | null; reps: number | null; duration_seconds: number | null };
}

export interface LogExercise {
  template_id: string | null;
  title: string;
  notes?: string | null;
  section?: Section;
  added?: boolean;
  /** Set when the athlete swapped a planned exercise for this one in the workout: the planned one. */
  replaces?: { template_id: string | null; title: string } | null;
  target?: PlannedExercise | null;
  sets: LogSet[];
}

/** How an item's amount is given (ENDUR format): reps, a time or metres. */
export type ItemUnit = "reps" | "seconds" | "distance";
/** The unit the weight is typed and shown in; weight_kg always holds kilograms. */
/** "none": the athlete chose NO WEIGHT (absent = the automatic rule, hasLoad). */
export type LoadUnit = "kg" | "lbs" | "none";

/** A block of a HYROX session (ENDUR format): its items are repeated for `rounds`, with `rest_seconds` after each round. */
export interface HyroxBlock {
  id: string;
  name: string;
  section: "warmup" | "main" | "cooldown";
  rounds: number;
  rest_seconds: number;
  optional: boolean;
  type: "normal" | "emom" | "amrap";
  /** EMOM: one round every interval. */
  interval_seconds?: number | null;
  /** AMRAP: time cap; rounds done are counted in `amrap_rounds`. */
  cap_seconds?: number | null;
  amrap_rounds?: number | null;
  /** Rest after an exercise's last set, before the next exercise of the same round (default 0). */
  rest_between_exercises_seconds?: number;
  /** Rest after this block's last round, before the next block (default 0; ignored on the last block). */
  rest_after_seconds?: number;
}

export interface HyroxItem {
  /** Warm-up / cool-down item (round 0); absent for a round's run or station. */
  section?: "warmup" | "cooldown";
  round: number;
  segment_index: number;
  /** exercise = any other exercise (strength, drill, stretch, cardio machine) in a block. */
  segment_type: "run" | "station" | "prep" | "exercise";
  /** The block it belongs to (payload.blocks); absent on old payloads (see blocksOf). */
  block_id?: string;
  /** Exercise bank id when picked from the bank. */
  template_id?: string | null;
  unit?: ItemUnit;
  /** Weight shown in lbs (absent = kg); "none" = no weight. */
  load_unit?: LoadUnit;
  /** One exercise of its block: all its sets in all rounds share it (own sessions; absent on coach sessions). */
  ex_id?: string;
  /** 1-based set of the exercise in its round (absent = 1). rest_seconds = rest after this set. */
  set?: number;
  /** On every item of a reps-ladder exercise (one number per round). */
  ladder?: boolean;
  each_side?: boolean;
  station: string | null;
  label: string;
  target_text: string;
  notes: string;
  rest_seconds: number;
  ph: { weight_kg: number | null; reps: number | null; distance_meters: number | null; duration_seconds?: number | null };
  weight_kg: number | null;
  reps: number | null;
  distance_meters: number | null;
  duration_seconds: number | null;
  done: boolean;
}

/** One Strava lap or km split of a run. */
export interface RunLap {
  n: number;
  distance_km: number;
  moving_s: number;
  pace_s_per_km: number | null;
  avg_hr: number | null;
  max_hr: number | null;
}

export interface LogPayload {
  exercises?: LogExercise[];
  items?: HyroxItem[];
  /** HYROX blocks (ENDUR format); absent on old payloads and coach sessions (derived by blocksOf). */
  blocks?: HyroxBlock[];
  distance_km?: number | null;
  duration_seconds?: number | null;
  /** Run attached from Strava (source = strava). */
  strava_id?: string;
  pace_s_per_km?: number | null;
  avg_hr?: number | null;
  max_hr?: number | null;
  laps?: RunLap[];
  splits?: RunLap[];
  /** Per-step results from the watch (source = watch): i = step index, s = seconds. */
  steps?: WatchStep[];
  /** "test" = a try-out of the app or the watch, never a fitness test (those are training and count): never counts (load, station times, last, trend, BEST); "no_times" = only the station times do not count. */
  mark?: "test" | "no_times";
  /** Finish sheet: how it felt, body areas when there was pain (undefined = no pain), and whether the flag was set for the athlete. */
  feel?: Feel;
  pain?: string[];
  auto_flag?: boolean;
}

export type Feel = "easy" | "right" | "hard";

export interface WatchStep { i: number; k: string; n?: string; s: number; dist?: number; hr?: number; hrx?: number; rounds?: number }

export interface SessionLog {
  id: string;
  planned_session_id: string | null;
  date: string;
  kind: Kind;
  title: string;
  status: LogStatus;
  started_at: string | null;
  ended_at: string | null;
  rpe: number | null;
  notes: string;
  flag_for_coach: boolean;
  source: LogSource;
  payload: LogPayload;
  deleted: boolean;
  updated_at: string;
}

export type LogMap = Record<string, SessionLog>;

/** The athlete moved a planned session to another day (session_overrides). Not a plan edit: the
 *  coach's weekly push never touches it. new_date = the planned date means moved back. */
export interface SessionOverride {
  planned_session_id: string;
  new_date: string;
  moved_at: string;
  note: string;
  deleted: boolean;
  updated_at: string;
}
export type OverrideMap = Record<string, SessionOverride>;

/** A saved session ("My sessions"): lifting or HYROX, targets typed as values; copied into a log when used. */
export interface SessionTemplate {
  id: string;
  kind: "strength" | "hyrox";
  title: string;
  payload: SessionLog["payload"];
  deleted: boolean;
  updated_at: string;
}
export type TemplateMap = Record<string, SessionTemplate>;

/** A row on Today / Plan: a planned session, or an extra session logged in the app. */
export interface SessionRef {
  id: string; // planned id, or the log id for extras
  date: string;
  /** Planned date when the athlete moved it (override). */
  movedFrom?: string | null;
  kind: Kind;
  title: string;
  time: string | null;
  planned: PlannedSession | null;
  logId: string;
  /** An unplanned log the athlete planned ahead (status planned). */
  byYou?: boolean;
}

export interface LastEntry {
  date: string;
  title: string;
  sets: LogSet[]; // working sets only
}
export type LastIndex = Record<string, LastEntry>;
