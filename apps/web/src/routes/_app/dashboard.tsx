import { api } from "@itam/convex/api";
import { formatMinor, readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { AcknowledgmentSigner } from "~/components/acknowledgment-signer";
import { CheckField } from "~/components/check-field";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Skeleton } from "~/components/ui/skeleton";

export const Route = createFileRoute("/_app/dashboard")({
  component: DashboardPage,
});

function DashboardPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  const dashboard = useQuery(api.reporting.dashboard, access?.status === "allowed" ? {} : "skip");
  const pending = useQuery(
    api.custody.pendingAcknowledgments,
    access?.permissions.includes("acknowledgments.respond") ? {} : "skip",
  );
  const delivery = useQuery(
    api.notifications.deliveryMode,
    access?.permissions.includes("notifications.read") ? {} : "skip",
  );
  const setLayout = useMutation(api.reporting.setDashboardLayout);
  const loadSample = useMutation(api.alerts.loadSample);
  const [pendingLayout, setPendingLayout] = useState(false);

  // Wait for every query that inserts a section above the cards, so the
  // dashboard appears in one step instead of pushing the cards down.
  const sectionsLoading =
    (access?.permissions.includes("acknowledgments.respond") === true && pending === undefined) ||
    (access?.permissions.includes("notifications.read") === true && delivery === undefined);
  if (!access || access.status !== "allowed" || !access.user || dashboard === undefined || sectionsLoading) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-28 w-full" />
      </div>
    );
  }

  const visible = dashboard.cards.filter((card) => card.available && !card.hidden);
  const hiddenKeys = dashboard.cards.filter((card) => card.available && card.hidden).map((card) => card.key);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          {access.company?.brandName ?? "Nidus"} · {access.user.displayName}
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Tasks and KPIs stay inside {access.company?.name ?? "this company"}. Archived assets are counted
          separately and are not retired by an alert.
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
      {delivery?.mode === "fixtures" ? (
        <Card>
          <CardHeader>
            <CardTitle>Local notification preview</CardTitle>
            <CardDescription>
              Sample alerts stay in this company and do not call email, Teams, or Expo. They do not create assets.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void loadSample({})
                  .then((result) => toast.success(result.created > 0 ? "Sample alerts are in your inbox." : "Sample alerts were already loaded."))
                  .catch((error: unknown) => toast.error(readConvexError(error, "Could not load sample alerts.")));
              }}
            >
              Load sample alerts
            </Button>
          </CardContent>
        </Card>
      ) : null}
      <div className="flex flex-wrap gap-3">
        {dashboard.cards
          .filter((card) => card.available)
          .map((card) => (
            <CheckField
              key={card.key}
              id={`dashboard-${card.key}`}
              label={card.label}
              checked={!card.hidden}
              disabled={pendingLayout}
              onCheckedChange={() => {
                const next = card.hidden
                  ? hiddenKeys.filter((key) => key !== card.key)
                  : [...hiddenKeys, card.key];
                setPendingLayout(true);
                void setLayout({ hiddenCardKeys: next })
                  .catch((error: unknown) => toast.error(readConvexError(error, "Could not save the dashboard.")))
                  .finally(() => setPendingLayout(false));
              }}
            />
          ))}
      </div>
      {visible.some((card) => card.key === "tasks") && dashboard.tasks ? (
        <div className="grid gap-4 md:grid-cols-2">
          {dashboard.tasks.map((task) => (
            <Card key={task.key}>
              <CardHeader>
                <CardTitle>{task.title}</CardTitle>
                <CardDescription>{task.count} in this company</CardDescription>
              </CardHeader>
              <CardContent>
                {task.href === "/inventory" || task.href === "/discovery" || task.href === "/support" ? (
                  <Button asChild variant="outline" size="sm">
                    <Link to={task.href}>Open</Link>
                  </Button>
                ) : (
                  <p className="text-sm text-muted-foreground">Shown above when it is yours to sign.</p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}
      {visible.some((card) => card.key === "asset_kpis") && dashboard.assetKpis ? (
        <Card>
          <CardHeader>
            <CardTitle>Asset KPIs</CardTitle>
            <CardDescription>
              Active assets only. {dashboard.assetKpis.archivedExcluded} archived
              {dashboard.assetKpis.archivedExcluded === 1 ? " asset is" : " assets are"} excluded.
              {dashboard.assetKpis.capped ? " Counts stop at the scan cap." : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-4">
            <Metric label="Active" value={dashboard.assetKpis.active} />
            <Metric label="Assigned" value={dashboard.assetKpis.assigned} />
            <Metric label="In stock" value={dashboard.assetKpis.inStock} />
            <Metric label="Source absent" value={dashboard.assetKpis.sourceAbsent} />
          </CardContent>
        </Card>
      ) : null}
      {visible.some((card) => card.key === "alerts") && dashboard.alertSummary ? (
        <Card>
          <CardHeader>
            <CardTitle>Alerts</CardTitle>
            <CardDescription>
              {dashboard.alertSummary.unread} unread, {dashboard.alertSummary.urgentUnread} urgent.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {dashboard.alertSummary.latest.length === 0 ? (
              <p className="text-sm text-muted-foreground">No unread alerts.</p>
            ) : (
              dashboard.alertSummary.latest.map((alert) => (
                <p key={alert.id} className="text-sm">
                  <Badge variant={alert.severity === "urgent" ? "destructive" : "secondary"}>{alert.severity}</Badge>{" "}
                  {alert.title}
                </p>
              ))
            )}
          </CardContent>
        </Card>
      ) : null}
      {visible.some((card) => card.key === "reliability") && dashboard.reliability ? (
        <Card>
          <CardHeader>
            <CardTitle>Reliability</CardTitle>
            <CardDescription>Five qualifying Freshdesk tickets in 90 days open a review. Tickets do not archive the asset.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-6">
            <Metric label="Open reviews" value={dashboard.reliability.openReviews} />
            <Metric label="Replacement recommended" value={dashboard.reliability.replacementRecommended} />
            <Button asChild variant="outline" size="sm">
              <Link to="/support">Open support</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}
      {visible.some((card) => card.key === "integrations") && dashboard.integrations ? (
        <Card>
          <CardHeader>
            <CardTitle>Integration health</CardTitle>
            <CardDescription>Last Intune, Datto, and Freshdesk sync for this company. Secrets stay off this page.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-3">
            {dashboard.integrations.map((row) => (
              <div key={row.provider} className="rounded-md border p-3">
                <p className="text-sm font-medium capitalize">{row.provider}</p>
                <p className="text-sm text-muted-foreground">
                  {row.configured ? (row.enabled ? "Enabled" : "Saved, disabled") : "Not configured"}
                  {row.lastStatus ? ` · ${row.lastStatus}` : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  {row.lastFinishedAt ? new Date(row.lastFinishedAt).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "No finished run"}
                </p>
                {row.lastError ? <p className="text-xs text-destructive">{row.lastError}</p> : null}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
      {visible.some((card) => card.key === "financial") && dashboard.financial ? (
        <Card>
          <CardHeader>
            <CardTitle>Financial snapshot</CardTitle>
            <CardDescription>
              Straight-line book value over 36 months where purchase date and cost exist.{" "}
              {dashboard.financial.missingPurchaseData} active assets are missing purchase data.{" "}
              {dashboard.financial.warrantyExpiring30} warranties end within 30 days.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {dashboard.financial.currencies.length === 0 ? (
              <p className="text-sm text-muted-foreground">No purchase amounts to total yet.</p>
            ) : (
              dashboard.financial.currencies.map((row) => (
                <p key={row.currency} className="text-sm">
                  {row.currency}: book {formatMinor(row.bookValueMinor, row.currency)} across {row.assetCount} assets
                </p>
              ))
            )}
            {access.permissions.includes("reports.read") ? (
              <Button asChild variant="outline" size="sm" className="w-fit">
                <Link to="/reports">Open reports</Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}
