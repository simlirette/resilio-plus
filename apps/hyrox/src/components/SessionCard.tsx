import { STATUS_CLASS, STATUS_LABEL, type DisplayStatus } from "../lib/plan";

export function StatusPill({ status }: { status: DisplayStatus }) {
  return <span className={`st ${STATUS_CLASS[status] ?? ""}`}>{STATUS_LABEL[status]}</span>;
}
