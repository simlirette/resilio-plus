// Profile reads and writes (athlete_profile, body_weights, watch_tokens, the `connections` function). The app reads
// its own rows; edits need a connection (a failed save throws and the window keeps what was typed).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Conn, ConnectionsBody } from "../../supabase/functions/_shared/connections";
import type { ProfileRow, Weight } from "./profile";
import type { WatchCode } from "./watchcodes";

export interface ProfileData {
  athleteId: string;
  name: string;
  profile: ProfileRow | null;
  /** Latest body weight. */
  weight: Weight | null;
  codes: WatchCode[] | null;
  conns: ConnectionsBody | null;
}
export const PROFILE_CACHE_KEY = "hyrox.profile.v2"; // v2: birth_date + weight_unit
const PROFILE_COLS = "athlete_id,birth_date,train_days,max_session_min,training_place,injury,weight_unit,updated_at";
const CODE_COLS = "id,label,created_at,last_used_at,revoked_at";

export async function readProfile(client: SupabaseClient): Promise<ProfileData> {
  const a = await client.from("athletes").select("id,name").limit(1).maybeSingle();
  if (a.error || !a.data) throw a.error ?? new Error("no athlete");
  const athlete = a.data as { id: string; name: string };
  const [p, w, c, conns] = await Promise.all([
    client.from("athlete_profile").select(PROFILE_COLS).eq("athlete_id", athlete.id).maybeSingle(),
    client.from("body_weights").select("day,kg").eq("athlete_id", athlete.id).order("day", { ascending: false }).limit(1).maybeSingle(),
    client.from("watch_tokens").select(CODE_COLS).order("created_at", { ascending: false }),
    readConnections(client),
  ]);
  if (p.error) throw p.error;
  if (w.error) throw w.error;
  const weight = w.data ? { day: (w.data as Weight).day, kg: Number((w.data as Weight).kg) } : null;
  return { athleteId: athlete.id, name: athlete.name, profile: (p.data as ProfileRow | null) ?? null, weight,
    codes: c.error ? null : (c.data as WatchCode[]), conns };
}

/** Status of Polar and Strava; null when the function can't be reached (the rows show "—"). */
export async function readConnections(client: SupabaseClient): Promise<ConnectionsBody | null> {
  try {
    const { data, error } = await client.functions.invoke("connections", { body: { action: "status" } });
    if (error || !data?.polar || !data?.strava) return null;
    if (!data.garmin) data.garmin = { state: "none", last_success_at: null }; // a function not yet updated
    return data as ConnectionsBody;
  } catch { return null; }
}

const NO_NET = "Could not reach Garmin. Are you online?";

/** The `connections` answer of an action: the new Garmin status, or the function's plain-words message. */
async function garminAction(client: SupabaseClient, body: Record<string, unknown>): Promise<{ ok: true; garmin: Conn } | { ok: false; message: string }> {
  try {
    const { data, error } = await client.functions.invoke("connections", { body });
    if (!error && data?.garmin) return { ok: true, garmin: data.garmin as Conn };
    const ctx = (error as { context?: { json?: () => Promise<unknown> } } | null)?.context;
    const answer = ctx?.json ? ((await ctx.json().catch(() => null)) as { message?: unknown } | null) : null;
    return { ok: false, message: typeof answer?.message === "string" ? answer.message : NO_NET };
  } catch { return { ok: false, message: NO_NET }; }
}
/** Test the key and store it on the server (the app never keeps it). */
export const connectGarmin = (client: SupabaseClient, key: string) => garminAction(client, { action: "garmin_connect", key });
export const disconnectGarmin = (client: SupabaseClient) => garminAction(client, { action: "garmin_disconnect" });

export type ProfilePatch = Partial<Pick<ProfileRow, "birth_date" | "train_days" | "max_session_min" | "training_place" | "injury" | "weight_unit">>;

/** Insert the row or change only the given columns. */
export async function saveProfile(client: SupabaseClient, athleteId: string, patch: ProfilePatch): Promise<ProfileRow> {
  const { data, error } = await client.from("athlete_profile")
    .upsert({ athlete_id: athleteId, ...patch, updated_at: new Date().toISOString() }, { onConflict: "athlete_id" })
    .select(PROFILE_COLS).single();
  if (error) throw error;
  return data as ProfileRow;
}

/** One weight per day: saving again on the same day replaces it. */
export async function saveWeight(client: SupabaseClient, athleteId: string, day: string, kg: number): Promise<Weight> {
  const { error } = await client.from("body_weights")
    .upsert({ athlete_id: athleteId, day, kg, updated_at: new Date().toISOString() }, { onConflict: "athlete_id,day" });
  if (error) throw error;
  return { day, kg };
}

export function loadProfileCache(): ProfileData | null {
  try {
    const v = localStorage.getItem(PROFILE_CACHE_KEY);
    const d = v ? (JSON.parse(v) as ProfileData) : null;
    return d && typeof d.athleteId === "string" ? d : null;
  } catch { return null; }
}
export function saveProfileCache(d: ProfileData): void {
  try { localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(d)); } catch { /* the cache is optional */ }
}
