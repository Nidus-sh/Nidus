import { api } from "@itam/convex/api";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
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
    body: "Assignments request an acknowledgment. Intune can suggest a match later. It does not assign equipment.",
  },
  {
    title: "Reliability",
    body: "Five qualifying Freshdesk tickets in 90 days is the review rule. Ticket sync is not connected yet.",
  },
  {
    title: "Discovery",
    body: "Intune and Datto stay out of the official catalog until a person approves a candidate. Absence is flagged, never deleted.",
  },
];

function DashboardPage() {
  const access = useQuery(api.authz.getMyAccess, {});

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
          mappings. Discovery connectors are not live. Nothing here creates an asset from a scan.
        </p>
        <div className="flex flex-wrap gap-2">
          {access.roles.map((role) => (
            <Badge key={role.key} variant="secondary">
              {role.name}
            </Badge>
          ))}
        </div>
      </div>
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
