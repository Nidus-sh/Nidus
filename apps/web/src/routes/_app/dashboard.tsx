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
    title: "Asset KPIs",
    body: "Counts stay empty until the catalog milestone. Discovery will not invent assets to fill this card.",
  },
  {
    title: "Custody tasks",
    body: "Assignments, returns, and signature requests appear here after an IT user confirms them.",
  },
  {
    title: "Reliability",
    body: "Five qualifying Freshdesk tickets in 90 days is the review rule. No tickets are linked yet.",
  },
  {
    title: "Integrations",
    body: "Intune, Datto RMM, and Freshdesk sync runs are not connected. Failures will show here when they are.",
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
          {access.user.displayName}
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          This shell is the foundation milestone. Catalog editing, discovery
          approval, and custody signatures are later milestones. Your roles are
          calculated from Entra group object IDs.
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
              <p className="font-mono text-xs text-muted-foreground">Not in this milestone</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
