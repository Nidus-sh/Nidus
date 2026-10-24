import { api } from "@itam/convex/api";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { useState } from "react";
import { formatWhen } from "~/components/operator/format";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Skeleton } from "~/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";

export const Route = createFileRoute("/platform/_console/audit")({
  component: AuditPage,
});

function AuditPage() {
  const [action, setAction] = useState("");
  const [slug, setSlug] = useState("");
  const [page, setPage] = useState(1);
  const log = useQuery(api.platformConsole.auditLog, { action, slug, page });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Operator actions, plus events whose name starts with platform. Summaries that mention a secret, password, or hash are omitted.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="audit-action">Action contains</FieldLabel>
          <Input
            id="audit-action"
            value={action}
            placeholder="platform.company"
            onChange={(event) => {
              setAction(event.target.value);
              setPage(1);
            }}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="audit-slug">Company slug</FieldLabel>
          <Input
            id="audit-slug"
            value={slug}
            placeholder="northwind"
            onChange={(event) => {
              setSlug(event.target.value);
              setPage(1);
            }}
          />
        </Field>
      </div>
      {log === undefined ? (
        <Skeleton className="h-48" />
      ) : log.events.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No matching events</EmptyTitle>
            <EmptyDescription>
              {slug.trim()
                ? "That slug has no platform events in this scan, or the company was not found."
                : "Operator changes will appear here."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead>Company</TableHead>
                <TableHead>Summary</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {log.events.map((event) => (
                <TableRow key={event.id}>
                  <TableCell className="text-xs text-muted-foreground">{formatWhen(event.createdAt)}</TableCell>
                  <TableCell className="font-mono text-xs">{event.action}</TableCell>
                  <TableCell>{event.actor ?? "—"}</TableCell>
                  <TableCell className="font-mono text-xs">{event.slug ?? "—"}</TableCell>
                  <TableCell className="max-w-xs truncate text-xs text-muted-foreground">{event.summary ?? "Hidden"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex items-center justify-between gap-3 text-sm">
            <p className="text-muted-foreground">
              {log.total} {log.total === 1 ? "event" : "events"}
              {log.capped ? " · the scan reached its cap" : ""}
            </p>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>
                Previous
              </Button>
              <span className="tabular-nums">
                Page {log.page} of {Math.max(1, Math.ceil(log.total / log.pageSize))}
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
          </div>
        </>
      )}
    </div>
  );
}
