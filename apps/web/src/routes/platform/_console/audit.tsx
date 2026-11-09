import { api } from "@itam/convex/api";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { useState } from "react";
import { TableSkeleton } from "~/components/loading";
import { formatWhen } from "~/components/operator/format";
import { Page, PageHeader, SearchInput, TableFrame, TableMessage, Toolbar } from "~/components/page-kit";
import { Button } from "~/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";

export const Route = createFileRoute("/platform/_console/audit")({
  component: AuditPage,
});

function AuditPage() {
  const [action, setAction] = useState("");
  const [slug, setSlug] = useState("");
  const [page, setPage] = useState(1);
  const log = useQuery(api.platformConsole.auditLog, { action, slug, page });

  const pageCount = log ? Math.max(1, Math.ceil(log.total / log.pageSize)) : 1;

  return (
    <Page>
      <PageHeader
        title="Audit log"
        description="Operator actions, plus events whose name starts with platform. Summaries that mention a secret, password, or hash are omitted."
      />
      <div className="flex flex-col gap-3">
        <Toolbar>
          <SearchInput
            value={action}
            onChange={(next) => {
              setAction(next);
              setPage(1);
            }}
            placeholder="Action contains, e.g. platform.company"
            label="Action contains"
          />
          <SearchInput
            value={slug}
            onChange={(next) => {
              setSlug(next);
              setPage(1);
            }}
            placeholder="Company slug"
            label="Company slug"
            className="sm:max-w-56"
          />
        </Toolbar>
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Action</TableHead>
                <TableHead className="hidden sm:table-cell">Actor</TableHead>
                <TableHead className="hidden md:table-cell">Company</TableHead>
                <TableHead className="hidden lg:table-cell">Summary</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {log === undefined ? (
                <TableSkeleton colSpan={5} label="Loading events…" />
              ) : log.events.length === 0 ? (
                <TableMessage colSpan={5}>
                  {slug.trim()
                    ? "That slug has no platform events in this scan, or the company was not found."
                    : action.trim()
                      ? "No events match this action."
                      : "Operator changes will appear here."}
                </TableMessage>
              ) : (
                log.events.map((event) => (
                  <TableRow key={event.id}>
                    <TableCell className="text-xs whitespace-nowrap text-muted-foreground">{formatWhen(event.createdAt)}</TableCell>
                    <TableCell className="font-mono text-xs">{event.action}</TableCell>
                    <TableCell className="hidden sm:table-cell">{event.actor ?? "—"}</TableCell>
                    <TableCell className="hidden font-mono text-xs md:table-cell">{event.slug ?? "—"}</TableCell>
                    <TableCell className="hidden max-w-xs truncate text-xs text-muted-foreground lg:table-cell">
                      {event.summary ?? "Hidden"}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableFrame>
        {log && log.total > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <p className="text-muted-foreground">
              {log.total} {log.total === 1 ? "event" : "events"}
              {log.capped ? " · the scan reached its cap" : ""}
            </p>
            {pageCount > 1 ? (
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>
                  Previous
                </Button>
                <span className="tabular-nums text-muted-foreground">
                  Page {log.page} of {pageCount}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page * log.pageSize >= log.total}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </Page>
  );
}
