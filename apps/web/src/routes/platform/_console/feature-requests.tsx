import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { readConvexError } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { FEATURE_STATUS_LABELS, FeatureStatusBadge, voteLabel, type FeatureRequestStatus } from "~/components/feature-request-status";
import { OptionSelect } from "~/components/option-select";
import { formatWhen } from "~/components/operator/format";
import { Page, PageHeader, StatGrid, StatTile, Toolbar } from "~/components/page-kit";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Skeleton } from "~/components/ui/skeleton";

export const Route = createFileRoute("/platform/_console/feature-requests")({
  component: FeatureRequestsConsole,
});

type Listed = NonNullable<ReturnType<typeof useQuery<typeof api.featureRequests.listForOperator>>>[number];
type SettableStatus = Exclude<FeatureRequestStatus, "merged">;

const FILTERS = [
  { value: "active", label: "Open, planned, in progress" },
  { value: "all", label: "All except merged" },
  { value: "open", label: "Open" },
  { value: "planned", label: "Planned" },
  { value: "in_progress", label: "In progress" },
  { value: "shipped", label: "Shipped" },
  { value: "declined", label: "Not planned" },
  { value: "merged", label: "Merged" },
] as const;

const STATUS_OPTIONS = (["open", "planned", "in_progress", "shipped", "declined"] as const).map((value) => ({
  value,
  label: FEATURE_STATUS_LABELS[value],
}));

function FeatureRequestsConsole() {
  const list = useQuery(api.featureRequests.listForOperator, {});
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["value"]>("active");
  const [search, setSearch] = useState("");

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (list ?? [])
      .filter((row) => {
        if (filter === "active") return row.status === "open" || row.status === "planned" || row.status === "in_progress";
        if (filter === "all") return row.status !== "merged";
        return row.status === filter;
      })
      .filter((row) => !needle || row.title.toLowerCase().includes(needle) || row.votes.some((vote) => vote.companyName.toLowerCase().includes(needle)))
      .sort((left, right) => right.voteCount - left.voteCount || right.lastVotedAt - left.lastVotedAt);
  }, [list, filter, search]);

  const mergeTargets = useMemo(
    () => (list ?? []).filter((row) => row.status !== "merged").map((row) => ({ value: row.id, label: `${row.title} (${row.voteCount})` })),
    [list],
  );

  return (
    <Page>
      <PageHeader
        title="Feature requests"
        description="What company admins asked for, most votes first. Similar requests are merged automatically; merge any duplicates the matcher missed."
      />
      {list !== undefined && list.length > 0 ? (
        <StatGrid>
          <StatTile label="Open" value={list.filter((row) => row.status === "open").length} />
          <StatTile label="Planned or in progress" value={list.filter((row) => row.status === "planned" || row.status === "in_progress").length} />
          <StatTile label="Shipped" value={list.filter((row) => row.status === "shipped").length} />
          <StatTile
            label="Companies asking"
            value={new Set(list.flatMap((row) => row.votes.map((vote) => vote.companySlug))).size}
          />
        </StatGrid>
      ) : null}
      <Toolbar>
        <Input
          aria-label="Search requests"
          placeholder="Search titles or companies"
          className="max-w-xs"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <OptionSelect
          ariaLabel="Status filter"
          className="w-56"
          value={filter}
          onValueChange={(value) => setFilter(value as typeof filter)}
          options={FILTERS}
        />
      </Toolbar>
      {list === undefined ? (
        <Skeleton className="h-48 rounded-lg" />
      ) : visible.length === 0 ? (
        <Empty className="rounded-lg border">
          <EmptyHeader>
            <EmptyTitle>{list.length === 0 ? "No feature requests yet" : "Nothing matches"}</EmptyTitle>
            <EmptyDescription>
              {list.length === 0
                ? "Company admins send requests from Administration → Feature requests."
                : "Try another status or search."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {visible.map((row) => (
            <RequestCard key={row.id} row={row} mergeTargets={mergeTargets.filter((target) => target.value !== row.id)} />
          ))}
        </ul>
      )}
    </Page>
  );
}

function RequestCard({ row, mergeTargets }: { row: Listed; mergeTargets: Array<{ value: string; label: string }> }) {
  const setStatus = useMutation(api.featureRequests.setStatus);
  const merge = useMutation(api.featureRequests.merge);
  const [status, setStatusDraft] = useState<SettableStatus>(row.status === "merged" ? "open" : row.status);
  const [note, setNote] = useState(row.operatorNote ?? "");
  const [mergeInto, setMergeInto] = useState("");
  const [pending, setPending] = useState(false);
  const dirty = status !== row.status || note !== (row.operatorNote ?? "");

  return (
    <li className="rounded-lg border bg-card">
      <Collapsible>
        <div className="flex flex-wrap items-start gap-3 p-4">
          <div className="flex w-16 shrink-0 flex-col items-center rounded-md bg-muted px-2 py-1.5 text-center">
            <span className="text-lg font-semibold leading-none">{row.voteCount}</span>
            <span className="mt-1 text-[11px] text-muted-foreground">{row.voteCount === 1 ? "company" : "companies"}</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">{row.title}</p>
              <FeatureStatusBadge status={row.status} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {row.votes.map((vote) => vote.companyName).join(", ") || "No votes"} · first asked {formatWhen(row.createdAt)}
            </p>
            {row.operatorNote ? <p className="mt-2 text-sm">Note to companies: {row.operatorNote}</p> : null}
          </div>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="sm" className="group">
              Details
              <ChevronDown className="transition-transform group-data-[state=open]:rotate-180" />
            </Button>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent className="flex flex-col gap-4 border-t p-4">
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">What each company asked</h3>
            <ul className="flex flex-col gap-2">
              {row.votes.map((vote) => (
                <li key={`${vote.companySlug}-${vote.createdAt}`} className="rounded-md bg-muted/50 p-3 text-sm">
                  <p className="text-xs text-muted-foreground">
                    {vote.companyName} ({vote.companySlug}) · {vote.voterName} · {formatWhen(vote.createdAt)}
                    {vote.original ? " · first to ask" : ""}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap break-words">
                    {vote.original ? row.description || "No details given." : vote.note || "Upvoted without details."}
                  </p>
                </li>
              ))}
            </ul>
          </div>
          {row.status === "merged" ? (
            <p className="text-sm text-muted-foreground">Merged into another request. Its votes moved there.</p>
          ) : (
            <>
              <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  setPending(true);
                  void setStatus({ requestId: row.id, status, note: note.trim() ? note.trim() : null })
                    .then(() => toast.success("Request updated."))
                    .catch((caught: unknown) => toast.error(readConvexError(caught, "Update failed.")))
                    .finally(() => setPending(false));
                }}
              >
                <Field className="w-44">
                  <FieldLabel htmlFor={`status-${row.id}`}>Status</FieldLabel>
                  <OptionSelect id={`status-${row.id}`} value={status} onValueChange={(value) => setStatusDraft(value as SettableStatus)} options={STATUS_OPTIONS} />
                </Field>
                <Field className="min-w-64 flex-1">
                  <FieldLabel htmlFor={`note-${row.id}`}>Note shown to voting companies</FieldLabel>
                  <Input
                    id={`note-${row.id}`}
                    maxLength={500}
                    placeholder="e.g. Planned for March"
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                  />
                </Field>
                <Button type="submit" disabled={pending || !dirty}>
                  Save
                </Button>
              </form>
              {mergeTargets.length > 0 ? (
                <div className="flex flex-wrap items-end gap-3">
                  <Field className="min-w-64 flex-1">
                    <FieldLabel htmlFor={`merge-${row.id}`}>Duplicate of</FieldLabel>
                    <OptionSelect
                      id={`merge-${row.id}`}
                      value={mergeInto}
                      onValueChange={setMergeInto}
                      placeholder="Pick the request to keep"
                      options={mergeTargets}
                    />
                  </Field>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending || !mergeInto}
                    onClick={() => {
                      setPending(true);
                      void merge({ sourceId: row.id, targetId: mergeInto as Id<"featureRequests"> })
                        .then((result) => toast.success(`Merged. ${voteLabel(result.moved)} moved over.`))
                        .catch((caught: unknown) => toast.error(readConvexError(caught, "Merge failed.")))
                        .finally(() => setPending(false));
                    }}
                  >
                    Merge into it
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}
