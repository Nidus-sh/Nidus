import { api } from "@itam/convex/api";
import {
  DISCREPANCY_SOURCE_LABELS,
  DISCREPANCY_STATUSES,
  DISCREPANCY_STATUS_LABELS,
  readConvexError,
  type DiscrepancyStatus,
} from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { TableBlockSkeleton } from "~/components/loading";
import { OptionSelect } from "~/components/option-select";
import { Button } from "~/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";

export function DiscrepancyReview({
  canAdjust,
  canDismissStock,
  canDismissOther,
}: {
  canAdjust: boolean;
  canDismissStock: boolean;
  canDismissOther: boolean;
}) {
  const [status, setStatus] = useState<DiscrepancyStatus>("open");
  const rows = useQuery(api.discrepancies.list, { status });
  const resolve = useMutation(api.discrepancies.resolve);

  function decide(discrepancyId: string, decision: "dismiss" | "adjust") {
    void resolve({ discrepancyId: discrepancyId as never, decision })
      .then(() => toast.success(decision === "adjust" ? "Adjustment recorded" : "Discrepancy dismissed"))
      .catch((error: unknown) => toast.error(readConvexError(error, "Could not resolve the discrepancy.")));
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium">Discrepancies</h2>
          <p className="text-sm text-muted-foreground">
            Expected and actual stay on the record. Dismiss leaves balances alone. Adjust is an explicit stock movement.
          </p>
        </div>
        <OptionSelect
          ariaLabel="Discrepancy status"
          value={status}
          onValueChange={(value) => setStatus(value as DiscrepancyStatus)}
          options={DISCREPANCY_STATUSES.map((value) => ({
            value,
            label: DISCREPANCY_STATUS_LABELS[value],
          }))}
        />
      </div>
      {rows === undefined ? (
        <TableBlockSkeleton rows={4} columns={4} />
      ) : (
        <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Actor</TableHead>
              <TableHead>Expected</TableHead>
              <TableHead>Actual</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.discrepancies.map((row) => {
              const stockRelated = row.source === "stock_transfer" || Boolean(row.stockItemId);
              const canDismiss = stockRelated ? canDismissStock : canDismissOther;
              const canAdjustRow = canAdjust && row.source === "count" && Boolean(row.stockItemId);
              return (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-nowrap text-xs">
                    {new Date(row.createdAt).toLocaleString()}
                  </TableCell>
                  <TableCell>{DISCREPANCY_SOURCE_LABELS[row.source]}</TableCell>
                  <TableCell>{row.actorName}</TableCell>
                  <TableCell className="max-w-48 text-xs">{formatSide(row.expectedJson)}</TableCell>
                  <TableCell className="max-w-48 text-xs">{formatSide(row.actualJson)}</TableCell>
                  <TableCell>
                    {row.status === "open" ? (
                      <div className="flex gap-2">
                        {canDismiss ? (
                          <Button type="button" size="sm" variant="outline" onClick={() => decide(row.id, "dismiss")}>
                            Dismiss
                          </Button>
                        ) : null}
                        {canAdjustRow ? (
                          <Button type="button" size="sm" onClick={() => decide(row.id, "adjust")}>
                            Adjust
                          </Button>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {DISCREPANCY_STATUS_LABELS[row.status]}
                        {row.resolvedByName ? ` · ${row.resolvedByName}` : ""}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
            {rows.discrepancies.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground">
                  No {DISCREPANCY_STATUS_LABELS[status].toLowerCase()} discrepancies.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
        </div>
      )}
    </div>
  );
}

function formatSide(json: string) {
  try {
    const value = JSON.parse(json) as Record<string, unknown>;
    return Object.entries(value)
      .map(([key, item]) => `${key}: ${String(item)}`)
      .join(" · ");
  } catch {
    return json;
  }
}
