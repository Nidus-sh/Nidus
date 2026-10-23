import { api } from "@itam/convex/api";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { AcknowledgmentSigner } from "~/components/acknowledgment-signer";
import { Badge } from "~/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Skeleton } from "~/components/ui/skeleton";

export const Route = createFileRoute("/_app/dashboard")({
  component: DashboardPage,
});

const LATER = [
  {
    title: "Catalog",
    body: "Create, search, and archive tagged assets. Stock movements keep a durable ledger in the same write as the balance.",
  },
  {
    title: "Custody",
    body: "IT confirms an assignment. The handoff is complete only after the employee signs. Intune can suggest a primary user and never assigns by itself.",
  },
  {
    title: "Reliability",
    body: "Five qualifying Freshdesk tickets in 90 days opens a replacement review on Support. The asset stays in its current status until a person archives or retires it.",
  },
  {
    title: "Discovery",
    body: "Hourly Intune and Datto sync fills the approval queue. A missing device is flagged and the asset stays in the catalog.",
  },
];

function DashboardPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  const pending = useQuery(
    api.custody.pendingAcknowledgments,
    access?.permissions.includes("acknowledgments.respond") ? {} : "skip",
  );

  if (!access || access.status !== "allowed" || !access.user) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-28 w-full" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          {access.company?.brandName ?? "ITAM"} · {access.user.displayName}
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          {access.company?.name ?? "This company"} keeps its own catalog, stock, and Entra group
          mappings. Intune and Datto can propose devices. A person approves before an asset exists.
        </p>
        <div className="flex flex-wrap gap-2">
          {access.roles.map((role) => (
            <Badge key={role.key} variant="secondary">
              {role.name}
            </Badge>
          ))}
        </div>
      </div>
      <AcknowledgmentSigner acknowledgments={pending?.acknowledgments ?? []} />
      <div className="grid gap-4 md:grid-cols-2">
        {LATER.map((item) => (
          <Card key={item.title}>
            <CardHeader>
              <CardTitle>{item.title}</CardTitle>
              <CardDescription>{item.body}</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="font-mono text-xs text-muted-foreground">Inside this company</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
