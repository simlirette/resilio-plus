// Watch codes: made here, shown once, stored only as SHA-256 (watch_tokens). The watch sends the code in
// X-Watch-Token; the Edge Functions hash it and look it up. Rows are readable without the hash (column grants).
import { sha256Hex } from "../../supabase/functions/_shared/watch";

export interface WatchCode { id: string; label: string; created_at: string; last_used_at: string | null; revoked_at: string | null }

/** 32 random bytes as 43 URL-safe characters (the functions require at least 32). */
export function makeCode(bytes: Uint8Array = crypto.getRandomValues(new Uint8Array(32))): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const hashCode = sha256Hex;

/** "Never used", "Used 2 Dec" for a list row. */
export function usedText(c: Pick<WatchCode, "last_used_at" | "revoked_at">, fmt: (iso: string) => string): string {
  if (c.revoked_at) return `Revoked ${fmt(c.revoked_at)}`;
  return c.last_used_at ? `Last used ${fmt(c.last_used_at)}` : "Never used";
}
