import { Badge } from "~/components/ui/badge";

/** At or below this many units (and above zero) an item shows as low. */
export const LOW_STOCK_AT = 3;

export function stockLevel(onHand: number) {
  if (onHand <= 0) return "out" as const;
  if (onHand <= LOW_STOCK_AT) return "low" as const;
  return "ok" as const;
}

export function LevelBadge({ onHand }: { onHand: number }) {
  const level = stockLevel(onHand);
  if (level === "out") return <Badge variant="destructive">Out</Badge>;
  if (level === "low") {
    return (
      <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-400">
        Low
      </Badge>
    );
  }
  return null;
}
