import { api } from "@itam/convex/api";
import { readConvexError, type DashboardCard } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { CheckField } from "~/components/check-field";
import { Skeleton } from "~/components/ui/skeleton";

const CARD_DETAILS: Record<DashboardCard, string> = {
  tasks: "Acknowledgments waiting for you, open discrepancies, devices waiting for approval, and reviews.",
  asset_kpis: "Active, assigned, in stock, and source-absent counts. Archived assets stay out.",
  alerts: "Unread alerts, including how many are urgent.",
  reliability: "Open five-in-90 reviews and assets recommended for replacement.",
  integrations: "Last sync for each integration that is turned on: Intune, Datto RMM, Jamf Pro, Kandji, Google Workspace and Freshdesk.",
  financial: "Book value where a purchase date and cost exist, plus warranties ending soon.",
};

/** Which dashboard sections this user sees. Saved per user, per company, on every change. */
export function DashboardCardsEditor() {
  const dashboard = useQuery(api.reporting.dashboard, {});
  const setLayout = useMutation(api.reporting.setDashboardLayout);
  const [pending, setPending] = useState(false);

  if (dashboard === undefined) {
    return <Skeleton className="h-28 w-full" />;
  }

  const cards = dashboard.cards.filter((card) => card.available);
  const hiddenKeys = cards.filter((card) => card.hidden).map((card) => card.key);

  if (cards.length === 0) {
    return <p className="text-sm text-muted-foreground">No dashboard sections are available for your role.</p>;
  }

  return (
    <ul className="flex flex-col divide-y rounded-md border">
      {cards.map((card) => (
        <li key={card.key} className="px-3 py-3">
          <CheckField
            id={`dashboard-${card.key}`}
            label={card.label}
            checked={!card.hidden}
            disabled={pending}
            onCheckedChange={(checked) => {
              const next = checked ? hiddenKeys.filter((key) => key !== card.key) : [...hiddenKeys, card.key];
              setPending(true);
              void setLayout({ hiddenCardKeys: next })
                .catch((error: unknown) => toast.error(readConvexError(error, "Could not save the dashboard.")))
                .finally(() => setPending(false));
            }}
          />
          <p className="mt-1 pl-6 text-sm text-muted-foreground">{CARD_DETAILS[card.key as DashboardCard]}</p>
        </li>
      ))}
    </ul>
  );
}
