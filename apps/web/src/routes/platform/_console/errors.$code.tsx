import { api } from "@itam/convex/api";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { ChevronLeft, Copy } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { formatWhen } from "~/components/operator/format";
import { Page, PageHeader, Section } from "~/components/page-kit";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";

export const Route = createFileRoute("/platform/_console/errors/$code")({
  head: ({ params }) => ({ meta: [{ title: `${params.code} · Errors · Nidus Platform` }] }),
  component: ErrorDetailPage,
});

const KINDS: Record<string, string> = { Q: "Query", M: "Mutation", A: "Action", H: "HTTP action" };

function Row({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="grid gap-1 border-b py-3 last:border-b-0 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className={mono ? "font-mono text-xs break-all" : "text-sm break-words"}>{children ?? "—"}</dd>
    </div>
  );
}

function copy(value: string, label: string) {
  void navigator.clipboard
    .writeText(value)
    .then(() => toast.success(`${label} copied.`))
    .catch(() => toast.error(`Could not copy the ${label.toLowerCase()}.`));
}

function ErrorDetailPage() {
  const { code } = Route.useParams();
  const error = useQuery(api.clientErrors.get, { code });
  const back = (
    <Link to="/platform/errors" className="inline-flex items-center gap-1 hover:text-foreground">
      <ChevronLeft className="size-4" />
      Errors
    </Link>
  );

  if (error === undefined) {
    return (
      <Page>
        <PageHeader eyebrow={back} title={code} />
        <Skeleton className="h-48 w-full" />
      </Page>
    );
  }
  if (error === null) {
    return (
      <Page>
        <PageHeader
          eyebrow={back}
          title="Error code not found"
          description={
            <>
              Nothing is recorded for <span className="font-mono">{code}</span>. It may be older than 30 days, mistyped, or the
              browser could not report it.
            </>
          }
        />
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        eyebrow={back}
        title={<span className="font-mono">{error.code}</span>}
        description={error.shown ?? undefined}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => copy(error.code, "Code")}>
              <Copy />
              Copy code
            </Button>
            {error.requestId ? (
              <Button type="button" variant="outline" size="sm" onClick={() => copy(error.requestId!, "Request ID")}>
                <Copy />
                Copy request ID
              </Button>
            ) : null}
          </div>
        }
      />
      <Section
        title="What happened"
        description="Search the backend logs for the request ID to see the full server error. In production the browser only receives a generic message."
      >
        <dl className="rounded-lg border bg-card px-4">
          <Row label="Function" mono>
            {error.functionName ? `${error.functionName}${error.functionKind ? ` (${KINDS[error.functionKind] ?? error.functionKind})` : ""}` : null}
          </Row>
          <Row label="Request ID" mono>
            {error.requestId}
          </Row>
          <Row label="Message" mono>
            {error.detail}
          </Row>
          <Row label="First seen">{formatWhen(error.createdAt)}</Row>
          <Row label="Last seen">{formatWhen(error.lastSeenAt)}</Row>
          <Row label="Times seen">{error.count}</Row>
        </dl>
      </Section>
      <Section title="Where">
        <dl className="rounded-lg border bg-card px-4">
          <Row label="Company">
            {error.company ? (
              <Link to="/platform/tenants/$slug" params={{ slug: error.company.slug }} className="text-primary hover:underline">
                {error.company.name} ({error.company.slug})
              </Link>
            ) : null}
          </Row>
          <Row label="Person">{error.user ? `${error.user.name}${error.user.email ? ` · ${error.user.email}` : ""}` : null}</Row>
          <Row label="Page" mono>
            {error.host || error.path ? `${error.host ?? ""}${error.path ?? ""}` : null}
          </Row>
          <Row label="Browser" mono>
            {error.userAgent}
          </Row>
        </dl>
      </Section>
    </Page>
  );
}
