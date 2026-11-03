import { api } from "@itam/convex/api";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { formatWhen } from "~/components/operator/format";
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
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Messages</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Contact form submissions from nidus.sh, newest first. Every message is saved here, even when the notification email could not be
          sent.
        </p>
      </div>
      {list === undefined ? (
        <Skeleton className="h-48" />
      ) : list.submissions.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No messages yet</EmptyTitle>
            <EmptyDescription>Requests sent from the contact page will appear here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="grid gap-4">
          {list.submissions.map((row) => (
            <li key={row.id} className="rounded-xl border bg-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">
                    {row.name} <span className="text-muted-foreground">· {row.company}</span>
                  </p>
                  <a className="text-sm text-primary underline-offset-4 hover:underline" href={`mailto:${row.email}`}>
                    {row.email}
                  </a>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{formatWhen(row.createdAt)}</span>
                  <EmailBadge status={row.emailStatus} error={row.emailError} />
                </div>
              </div>
              <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
                <div>
                  <dt className="inline">IT team size: </dt>
                  <dd className="inline text-foreground">{row.teamSize || "Not given"}</dd>
                </div>
                <div>
                  <dt className="inline">SSO add-on: </dt>
                  <dd className="inline text-foreground">{row.ssoInterest ? "Interested" : "Not yet"}</dd>
                </div>
              </dl>
              {row.message ? <p className="mt-3 whitespace-pre-wrap break-words text-sm">{row.message}</p> : null}
            </li>
          ))}
        </ul>
      )}
      {list?.capped ? <p className="text-sm text-muted-foreground">Showing the newest 50 messages.</p> : null}
    </div>
  );
}
