import { api } from "@itam/convex/api";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { useMemo, useState } from "react";
import { formatWhen } from "~/components/operator/format";
import { Page, PageHeader, StatGrid, StatTile, Toolbar } from "~/components/page-kit";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Input } from "~/components/ui/input";
import { Skeleton } from "~/components/ui/skeleton";

export const Route = createFileRoute("/platform/_console/demo-feedback")({
  component: DemoFeedbackPage,
});

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function DemoFeedbackPage() {
  const list = useQuery(api.demoFeedback.listForOperator, {});
  const [search, setSearch] = useState("");
  const [now] = useState(() => Date.now());

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (list ?? []).filter(
      (row) => !needle || row.email.includes(needle) || row.thoughts.toLowerCase().includes(needle) || row.wish.toLowerCase().includes(needle),
    );
  }, [list, search]);

  return (
    <Page>
      <PageHeader
        title="Demo feedback"
        description="What visitors said when they left the public demo, newest first. Emails are what they typed and are not verified."
      />
      {list !== undefined && list.length > 0 ? (
        <StatGrid>
          <StatTile label="Responses" value={list.length} hint={list.length >= 200 ? "Newest 200 shown" : undefined} />
          <StatTile label="Last 7 days" value={list.filter((row) => row.createdAt > now - WEEK_MS).length} />
          <StatTile label="With a wish" value={list.filter((row) => row.wish).length} />
          <StatTile label="People" value={new Set(list.map((row) => row.email)).size} />
        </StatGrid>
      ) : null}
      <Toolbar>
        <Input
          aria-label="Search feedback"
          placeholder="Search emails or answers"
          className="max-w-xs"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </Toolbar>
      {list === undefined ? (
        <Skeleton className="h-48 rounded-lg" />
      ) : visible.length === 0 ? (
        <Empty className="rounded-lg border">
          <EmptyHeader>
            <EmptyTitle>{list.length === 0 ? "No demo feedback yet" : "Nothing matches"}</EmptyTitle>
            <EmptyDescription>
              {list.length === 0 ? "Visitors are asked for feedback when they exit the demo." : "Try another search."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="divide-y rounded-lg border">
          {visible.map((row) => (
            <li key={row.id} className="flex flex-col gap-3 p-4 sm:px-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <a className="font-medium text-primary underline-offset-4 hover:underline" href={`mailto:${row.email}`}>
                  {row.email}
                </a>
                <span className="text-xs text-muted-foreground">
                  {formatWhen(row.createdAt)}
                  {row.path ? <> · left from <span className="font-mono">{row.path}</span></> : null}
                </span>
              </div>
              {row.thoughts ? (
                <div className="text-sm">
                  <p className="text-xs font-medium text-muted-foreground">What they thought</p>
                  <p className="mt-1 whitespace-pre-wrap break-words">{row.thoughts}</p>
                </div>
              ) : null}
              {row.wish ? (
                <div className="text-sm">
                  <p className="text-xs font-medium text-muted-foreground">What they wish it had</p>
                  <p className="mt-1 whitespace-pre-wrap break-words">{row.wish}</p>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
