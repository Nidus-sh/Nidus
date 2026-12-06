import { api } from "@itam/convex/api";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { formatWhen } from "~/components/operator/format";
import { Page, PageHeader, StatGrid, StatTile } from "~/components/page-kit";
import { Badge } from "~/components/ui/badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Skeleton } from "~/components/ui/skeleton";

export const Route = createFileRoute("/platform/_console/messages")({
  component: MessagesPage,
});

function EmailBadge({ status, error }: { status: "pending" | "sent" | "failed"; error: string | null }) {
  if (status === "sent") return <Badge variant="secondary">Emailed</Badge>;
  if (status === "failed")
    return (
      <Badge variant="outline" title={error ?? undefined}>
        Not emailed
      </Badge>
    );
  return <Badge variant="outline">Email pending</Badge>;
}

function MessagesPage() {
  const list = useQuery(api.contact.listForOperator, {});

  return (
    <Page>
      <PageHeader
        title="Messages"
        description="Contact form submissions from nidus.sh, newest first. Every message is saved here, even when the notification email could not be sent."
      />
      {list !== undefined && list.submissions.length > 0 ? (
        <StatGrid>
          <StatTile label="Messages" value={list.submissions.length} hint={list.capped ? "Newest 50 shown" : undefined} />
          <StatTile
            label="Interested in SSO"
            value={list.submissions.filter((row) => row.ssoInterest).length}
          />
          <StatTile label="Emailed" value={list.submissions.filter((row) => row.emailStatus === "sent").length} />
          <StatTile
            label="Not emailed"
            value={list.submissions.filter((row) => row.emailStatus === "failed").length}
            tone={list.submissions.some((row) => row.emailStatus === "failed") ? "warn" : undefined}
          />
        </StatGrid>
      ) : null}
      {list === undefined ? (
        <Skeleton className="h-48 rounded-lg" />
      ) : list.submissions.length === 0 ? (
        <Empty className="rounded-lg border">
          <EmptyHeader>
            <EmptyTitle>No messages yet</EmptyTitle>
            <EmptyDescription>Requests sent from the contact page will appear here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="divide-y rounded-lg border">
          {list.submissions.map((row) => (
            <li key={row.id} className="p-4 sm:px-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold">
                    {row.name.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                  <p className="font-medium">
                    {row.name} <span className="text-muted-foreground">· {row.company}</span>
                  </p>
                  <a className="text-sm text-primary underline-offset-4 hover:underline" href={`mailto:${row.email}`}>
                    {row.email}
                  </a>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{formatWhen(row.createdAt)}</span>
                  <EmailBadge status={row.emailStatus} error={row.emailError} />
                </div>
              </div>
              <dl className="mt-3 flex sm:pl-12 flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
                <div>
                  <dt className="inline">IT team size: </dt>
                  <dd className="inline text-foreground">{row.teamSize || "Not given"}</dd>
                </div>
                <div>
                  <dt className="inline">SSO add-on: </dt>
                  <dd className="inline text-foreground">{row.ssoInterest ? "Interested" : "Not yet"}</dd>
                </div>
              </dl>
              {row.message ? <p className="mt-3 rounded-md bg-muted/50 p-3 text-sm whitespace-pre-wrap break-words sm:ml-12">{row.message}</p> : null}
            </li>
          ))}
        </ul>
      )}
      {list?.capped ? <p className="text-sm text-muted-foreground">Showing the newest 50 messages.</p> : null}
    </Page>
  );
}
