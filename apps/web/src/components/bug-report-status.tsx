import { ToneBadge, type Tone } from "~/components/status-badges";

export type BugReportStatus = "new" | "investigating" | "fixed" | "closed";

export const BUG_STATUS_LABELS: Record<BugReportStatus, string> = {
  new: "Received",
  investigating: "Investigating",
  fixed: "Fixed",
  closed: "Closed",
};

const BUG_STATUS_TONES: Record<BugReportStatus, Tone> = {
  new: "info",
  investigating: "warn",
  fixed: "good",
  closed: "muted",
};

export function BugStatusBadge({ status }: { status: BugReportStatus }) {
  return <ToneBadge tone={BUG_STATUS_TONES[status]}>{BUG_STATUS_LABELS[status]}</ToneBadge>;
}
