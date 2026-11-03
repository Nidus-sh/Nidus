import { Badge } from "~/components/ui/badge";

export function formatWhen(ms: number) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(ms);
}

export function StageBadge({ stage }: { stage: string }) {
  const label =
    stage === "active"
      ? "Active"
      : stage === "suspended"
        ? "Suspended"
        : stage === "pending"
          ? "Pending"
          : stage === "preview"
            ? "Preview"
            : stage === "archived"
              ? "Archived"
              : stage === "deleting"
                ? "Deleting"
                : stage;
  const variant =
    stage === "suspended" || stage === "deleting"
      ? "destructive"
      : stage === "active"
        ? "secondary"
        : "outline";
  return <Badge variant={variant}>{label}</Badge>;
}

export function ceiling(value: number | null) {
  return value === null ? "No ceiling" : String(value);
}
