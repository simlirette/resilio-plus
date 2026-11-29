export interface Ring { name: string; raw: string; score: number | null; color: "green" | "yellow" | "red" | null }
export interface ReadError { error: string }
export function isError(value: unknown): value is ReadError {
  return typeof value === "object" && value !== null && "error" in value;
}

interface Envelope<T> { ok: boolean; message: string; data: T }

export async function getPage<T>(path: string): Promise<T> {
  const response = await fetch(path);
  const body = (await response.json()) as Envelope<T>;
  if (!response.ok || !body.ok) throw new Error(body.message || "Couldn't load this page");
  return body.data;
}

export async function runSync(): Promise<void> {
  const response = await fetch("/api/sync", { method: "POST", headers: { "X-Resilio-Sync": "1" } });
  const body = (await response.json()) as Envelope<unknown>;
  if (response.status === 409) throw new Error("A sync is already running");
  if (!response.ok || !body.ok) throw new Error(body.message || "Sync failed");
}
