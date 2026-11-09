import { stockLevel } from "@itam/shared";
import { Badge } from "~/components/ui/badge";

/** Out at zero; low at or below the item's reorder point (see `effectiveReorderPoint`). */
export function LevelBadge({ onHand, reorderPoint }: { onHand: number; reorderPoint: number }) {
  const level = stockLevel(onHand, reorderPoint);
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
