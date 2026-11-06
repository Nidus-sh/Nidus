import { Badge } from "~/components/ui/badge";

export type FeatureRequestStatus = "open" | "planned" | "in_progress" | "shipped" | "declined" | "merged";

export const FEATURE_STATUS_LABELS: Record<FeatureRequestStatus, string> = {
  open: "Open",
  planned: "Planned",
  in_progress: "In progress",
  shipped: "Shipped",
  declined: "Not planned",
  merged: "Merged",
};

export function FeatureStatusBadge({ status }: { status: FeatureRequestStatus }) {
  const variant = status === "shipped" || status === "in_progress" ? "default" : status === "planned" ? "secondary" : "outline";
  return <Badge variant={variant}>{FEATURE_STATUS_LABELS[status]}</Badge>;
}

export function voteLabel(count: number) {
  return count === 1 ? "1 company" : `${count} companies`;
}
