import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { BUG_STATUS_LABELS, BugStatusBadge, type BugReportStatus } from "~/components/bug-report-status";
import { OptionSelect } from "~/components/option-select";
import { formatWhen } from "~/components/operator/format";
import { Page, PageHeader, StatGrid, StatTile, Toolbar } from "~/components/page-kit";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Skeleton } from "~/components/ui/skeleton";
import { Textarea } from "~/components/ui/textarea";

export const Route = createFileRoute("/platform/_console/bug-reports")({
  component: BugReportsConsole,
});

type Listed = NonNullable<ReturnType<typeof useQuery<typeof api.bugReports.listForOperator>>>[number];

const STATUSES = ["new", "investigating", "fixed", "closed"] as const satisfies readonly BugReportStatus[];

const FILTERS = [
  { value: "active", label: "Received or investigating" },
  { value: "all", label: "All" },
  ...STATUSES.map((value) => ({ value, label: BUG_STATUS_LABELS[value] })),
] as const;

const STATUS_OPTIONS = STATUSES.map((value) => ({ value, label: BUG_STATUS_LABELS[value] }));

function BugReportsConsole() {
  const list = useQuery(api.bugReports.listForOperator, {});
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["value"]>("active");
  const [search, setSearch] = useState("");

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (list ?? [])
      .filter((row) => (filter === "active" ? row.status === "new" || row.status === "investigating" : filter === "all" || row.status === filter))
      .filter(
        (row) =>
          !needle ||
          row.title.toLowerCase().includes(needle) ||
          row.companyName.toLowerCase().includes(needle) ||
          row.companySlug.includes(needle) ||
          row.errorCodes.some((code) => code.toLowerCase().includes(needle)),
      );
  }, [list, filter, search]);

  return (
    <Page>
      <PageHeader
        title="Bug reports"
        description="What people in customer companies reported, newest first. Your reply shows to the reporter and their company's admins."
      />
      {list !== undefined && list.length > 0 ? (
        <StatGrid>
          <StatTile label="Received" value={list.filter((row) => row.status === "new").length} tone={list.some((row) => row.status === "new") ? "warn" : undefined} />
          <StatTile label="Investigating" value={list.filter((row) => row.status === "investigating").length} />
          <StatTile label="Fixed" value={list.filter((row) => row.status === "fixed").length} />
          <StatTile label="Companies reporting" value={new Set(list.map((row) => row.companySlug)).size} />
        </StatGrid>
      ) : null}
      <Toolbar>
        <Input
          aria-label="Search reports"
          placeholder="Search titles, companies, or codes"
          className="max-w-xs"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <OptionSelect ariaLabel="Status filter" className="w-56" value={filter} onValueChange={(value) => setFilter(value as typeof filter)} options={FILTERS} />
      </Toolbar>
      {list === undefined ? (
        <Skeleton className="h-48 rounded-lg" />
      ) : visible.length === 0 ? (
        <Empty className="rounded-lg border">
          <EmptyHeader>
            <EmptyTitle>{list.length === 0 ? "No bug reports yet" : "Nothing matches"}</EmptyTitle>
            <EmptyDescription>
              {list.length === 0 ? "People send reports from the profile menu → Report a bug." : "Try another status or search."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {visible.map((row) => (
            <ReportCard key={row.id} row={row} />
          ))}
        </ul>
      )}
    </Page>
  );
}

function ReportCard({ row }: { row: Listed }) {
  const setStatus = useMutation(api.bugReports.setStatus);
  const [status, setStatusDraft] = useState<BugReportStatus>(row.status);
  const [note, setNote] = useState(row.operatorNote ?? "");
  const [pending, setPending] = useState(false);
  const dirty = status !== row.status || note.trim() !== (row.operatorNote ?? "");

  return (
    <li className="rounded-lg border bg-card">
      <Collapsible defaultOpen={row.status === "new"}>
        <div className="flex flex-wrap items-start gap-3 p-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">{row.title}</p>
              <BugStatusBadge status={row.status} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {row.companySlug ? (
                <Link to="/platform/tenants/$slug" params={{ slug: row.companySlug }} className="hover:underline">
                  {row.companyName}
                </Link>
              ) : (
                row.companyName
              )}{" "}
              · {row.reporterName}
              {row.reporterEmail ? ` <${row.reporterEmail}>` : ""} · {formatWhen(row.createdAt)}
            </p>
          </div>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="sm" className="group">
              Details
              <ChevronDown className="transition-transform group-data-[state=open]:rotate-180" />
            </Button>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent className="flex flex-col gap-4 border-t p-4">
          <div className="flex flex-col gap-1 text-sm">
            <h3 className="font-medium">What happened</h3>
            <p className="whitespace-pre-wrap break-words">{row.details}</p>
            {row.expected ? (
              <>
                <h3 className="mt-2 font-medium">Expected</h3>
                <p className="whitespace-pre-wrap break-words">{row.expected}</p>
              </>
            ) : null}
          </div>
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[8rem_1fr]">
            <dt className="text-muted-foreground">Page</dt>
            <dd className="font-mono break-all">{row.path ?? "—"}</dd>
            <dt className="text-muted-foreground">Error codes</dt>
            <dd className="flex flex-wrap gap-2">
              {row.errorCodes.length === 0
                ? "—"
                : row.errorCodes.map((code) => (
                    <Link key={code} to="/platform/errors/$code" params={{ code }} className="font-mono hover:underline">
                      {code}
                    </Link>
                  ))}
            </dd>
            <dt className="text-muted-foreground">Browser</dt>
            <dd className="break-all text-xs">{row.userAgent ?? "—"}</dd>
          </dl>
          {row.screenshotUrl ? (
            <a href={row.screenshotUrl} target="_blank" rel="noreferrer" className="w-fit">
              <img src={row.screenshotUrl} alt="Screenshot from the reporter" className="max-h-72 rounded-md border object-contain" />
            </a>
          ) : null}
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              setPending(true);
              void setStatus({ reportId: row.id, status, note: note.trim() ? note.trim() : null })
                .then(() => toast.success("Report updated."))
                .catch((caught: unknown) => toast.error(readConvexError(caught, "Update failed.")))
                .finally(() => setPending(false));
            }}
          >
            <div className="flex flex-wrap items-end gap-3">
              <Field className="w-44">
                <FieldLabel htmlFor={`status-${row.id}`}>Status</FieldLabel>
                <OptionSelect id={`status-${row.id}`} value={status} onValueChange={(value) => setStatusDraft(value as BugReportStatus)} options={STATUS_OPTIONS} />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor={`note-${row.id}`}>Reply shown to the company</FieldLabel>
              <Textarea
                id={`note-${row.id}`}
                rows={2}
                maxLength={1000}
                placeholder="e.g. Found it. The fix ships today."
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </Field>
            <div>
              <Button type="submit" disabled={pending || !dirty}>
                Save
              </Button>
            </div>
          </form>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}
