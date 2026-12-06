import { ASSET_STATUS_LABELS, type AssetStatus } from "@itam/shared";
import { Badge } from "~/components/ui/badge";
import { cn } from "~/lib/utils";

/** Soft colored pill. Tones are shared so every page reads the same way. */
export type Tone = "neutral" | "good" | "info" | "warn" | "bad" | "muted";

const TONE_CLASSES: Record<Tone, string> = {
  neutral: "border-border text-foreground",
  good: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  info: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  warn: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  bad: "border-destructive/30 bg-destructive/10 text-destructive",
  muted: "border-border bg-muted text-muted-foreground",
};

export function ToneBadge({ tone = "neutral", className, children }: { tone?: Tone; className?: string; children: React.ReactNode }) {
  return (
    <Badge variant="outline" className={cn("font-normal", TONE_CLASSES[tone], className)}>
      {children}
    </Badge>
  );
}

const ASSET_STATUS_TONES: Record<AssetStatus, Tone> = {
  assigned: "info",
  in_stock: "good",
  in_repair: "warn",
  pending: "neutral",
  lost: "bad",
  retired: "muted",
};

export function AssetStatusBadge({ status, archived }: { status: AssetStatus; archived?: boolean }) {
  if (archived) return <ToneBadge tone="muted">Archived</ToneBadge>;
  return <ToneBadge tone={ASSET_STATUS_TONES[status]}>{ASSET_STATUS_LABELS[status]}</ToneBadge>;
}
