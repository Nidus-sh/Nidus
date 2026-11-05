import { api } from "@itam/convex/api";
import { readConvexError, type DashboardCard } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { CheckField } from "~/components/check-field";
import { Skeleton } from "~/components/ui/skeleton";

export const Route = createFileRoute("/_app/dashboard/customize")({
  head: () => ({ meta: [{ title: "Customize dashboard · Nidus" }] }),
  component: CustomizeDashboardPage,
});

const CARD_DETAILS: Record<DashboardCard, string> = {
  tasks: "Acknowledgments waiting for you, open discrepancies, devices waiting for approval, and reviews.",
  asset_kpis: "Active, assigned, in stock, and source-absent counts. Archived assets stay out.",
  alerts: "Unread alerts, including how many are urgent.",
  reliability: "Open five-in-90 reviews and assets recommended for replacement.",
  integrations: "Last sync for Intune, Datto, and Freshdesk once that integration is turned on.",
  financial: "Book value where a purchase date and cost exist, plus warranties ending soon.",
};

function CustomizeDashboardPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  const dashboard = useQuery(api.reporting.dashboard, access?.status === "allowed" ? {} : "skip");
  const setLayout = useMutation(api.reporting.setDashboardLayout);
  const [pendingLayout, setPendingLayout] = useState(false);

  if (!access || access.status !== "allowed" || dashboard === undefined) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-28 w-full" />
      </div>
    );
  }

  const cards = dashboard.cards.filter((card) => card.available);
  const hiddenKeys = cards.filter((card) => card.hidden).map((card) => card.key);

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link to="/dashboard" className="text-sm text-muted-foreground underline">
          Dashboard
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Customize dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Choose which sections appear on your dashboard. This is saved for you in{" "}
          {access.company?.name ?? "this company"}.
        </p>
      </div>
      {cards.length === 0 ? (
        <p className="text-sm text-muted-foreground">No dashboard sections are available for your role.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {cards.map((card) => (
            <li key={card.key} className="rounded-lg border p-4">
              <CheckField
                id={`dashboard-${card.key}`}
                label={card.label}
                checked={!card.hidden}
                disabled={pendingLayout}
                onCheckedChange={(checked) => {
                  const next = checked
                    ? hiddenKeys.filter((key) => key !== card.key)
                    : [...hiddenKeys, card.key];
                  setPendingLayout(true);
                  void setLayout({ hiddenCardKeys: next })
                    .catch((error: unknown) => toast.error(readConvexError(error, "Could not save the dashboard.")))
                    .finally(() => setPendingLayout(false));
                }}
              />
              <p className="mt-1 pl-6 text-sm text-muted-foreground">
                {CARD_DETAILS[card.key as DashboardCard]}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
