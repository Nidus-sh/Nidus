import { api } from "@itam/convex/api";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { useState } from "react";
import { TableSkeleton } from "~/components/loading";
import { formatWhen } from "~/components/operator/format";
import { Page, PageHeader, SearchInput, Section, TableFrame, TableMessage, Toolbar } from "~/components/page-kit";
import { Button } from "~/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";

export const Route = createFileRoute("/platform/_console/errors/")({
  head: () => ({ meta: [{ title: "Errors · Nidus Platform" }] }),
  validateSearch: (search: Record<string, unknown>): { q?: string } =>
    typeof search.q === "string" && search.q ? { q: search.q.slice(0, 120) } : {},
  component: ErrorsPage,
});

function ErrorsPage() {
  const navigate = useNavigate({ from: Route.fullPath });
  const { q = "" } = Route.useSearch();
  const [page, setPage] = useState(1);
  const result = useQuery(api.clientErrors.list, { search: q, page });
  const pageCount = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;

  return (
    <Page>
      <PageHeader
        title="Errors"
        description="Error codes people were shown (NX-…), newest first. Each one is recorded once with how often it was seen. Kept 30 days."
      />
      <div className="flex flex-col gap-3">
        <Toolbar>
          <SearchInput
            value={q}
            onChange={(next) => {
              setPage(1);
              void navigate({ search: next.trim() ? { q: next } : {}, replace: true });
            }}
            placeholder="Error code, request ID, function, message, page, or company slug"
            label="Search errors"
          />
        </Toolbar>
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Last seen</TableHead>
                <TableHead className="hidden md:table-cell">Function</TableHead>
                <TableHead className="hidden sm:table-cell">Company</TableHead>
                <TableHead className="hidden lg:table-cell">Shown</TableHead>
                <TableHead className="text-right">Seen</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result === undefined ? (
                <TableSkeleton colSpan={6} label="Loading errors…" />
              ) : result.errors.length === 0 ? (
                <TableMessage colSpan={6}>
                  {q.trim() ? "No error matches this search in the last 30 days." : "No error codes have been shown in the last 30 days."}
                </TableMessage>
              ) : (
                result.errors.map((error) => (
                  <TableRow key={error.code}>
                    <TableCell className="font-mono text-xs">
                      <Link to="/platform/errors/$code" params={{ code: error.code }} className="text-primary hover:underline">
                        {error.code}
                      </Link>
                    </TableCell>
                    <TableCell className="text-xs whitespace-nowrap text-muted-foreground">{formatWhen(error.lastSeenAt)}</TableCell>
                    <TableCell className="hidden font-mono text-xs md:table-cell">{error.functionName ?? "—"}</TableCell>
                    <TableCell className="hidden font-mono text-xs sm:table-cell">{error.company?.slug ?? "—"}</TableCell>
                    <TableCell className="hidden max-w-xs truncate text-xs text-muted-foreground lg:table-cell">
                      {error.shown ?? "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{error.count}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableFrame>
        {result && result.total > 0 && !result.exact ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <p className="text-muted-foreground">
              {result.total} {result.total === 1 ? "error" : "errors"}
              {result.capped ? " · searched the most recent 2,000" : ""}
            </p>
            {pageCount > 1 ? (
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>
                  Previous
                </Button>
                <span className="tabular-nums text-muted-foreground">
                  Page {result.page} of {pageCount}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page >= pageCount}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <SecurityEvents />
    </Page>
  );
}

/** Lockouts, two-step and passkey changes, and session revocations across every company. */
function SecurityEvents() {
  const result = useQuery(api.clientErrors.securityEvents, {});
  return (
    <Section
      title="Security events"
      description="The 50 most recent account security events across all companies and operators, from the audit log."
    >
      <TableFrame>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Event</TableHead>
              <TableHead className="hidden sm:table-cell">Company</TableHead>
              <TableHead className="hidden md:table-cell">Who</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result === undefined ? (
              <TableSkeleton colSpan={4} label="Loading security events…" />
            ) : result.events.length === 0 ? (
              <TableMessage colSpan={4}>No security events yet.</TableMessage>
            ) : (
              result.events.map((event) => (
                <TableRow key={event.id}>
                  <TableCell className="text-xs whitespace-nowrap text-muted-foreground">{formatWhen(event.createdAt)}</TableCell>
                  <TableCell className="text-sm">
                    {event.label}
                    <span className="ml-2 hidden font-mono text-xs text-muted-foreground lg:inline">{event.action}</span>
                  </TableCell>
                  <TableCell className="hidden font-mono text-xs sm:table-cell">{event.company?.slug ?? "—"}</TableCell>
                  <TableCell className="hidden text-xs md:table-cell">{event.who ?? "—"}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableFrame>
    </Section>
  );
}
