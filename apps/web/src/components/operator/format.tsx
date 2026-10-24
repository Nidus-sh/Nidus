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
            : stage;
  const variant =
    stage === "suspended" ? "destructive" : stage === "active" ? "secondary" : "outline";
  return <Badge variant={variant}>{label}</Badge>;
}

export function ceiling(value: number | null) {
  return value === null ? "No ceiling" : String(value);
}
