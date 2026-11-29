import type { ReactNode } from "react";
import { isError } from "../api";

export function Section<T>({ value, children, empty }: { value: T | { error: string } | null | undefined; children: (v: T) => ReactNode; empty?: string }) {
  if (isError(value)) return <p className="notice">Couldn't read this data</p>;
  if (value === null || value === undefined) return <p className="notice">{empty ?? "No data yet"}</p>;
  return <>{children(value as T)}</>;
}
