import { api } from "@itam/convex/api";
import {
  ADDON_KEYS,
  ADDONS,
  addonPriceMinor,
  ENTITLEMENT_LABELS,
  ENTITLEMENTS,
  formatPriceMinor,
  PLANS,
  type CapState,
} from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { Check, HeartHandshake, Gift, Minus } from "lucide-react";
import { PageSkeleton } from "~/components/loading";
import { DetailList, formatDate, PageHeader, Section, StatGrid, StatTile } from "~/components/page-kit";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { apexFromEnv } from "~/lib/company-host";

export const Route = createFileRoute("/_app/admin/billing")({
  head: () => ({ meta: [{ title: "Billing · Nidus" }] }),
  component: BillingPage,
});

const STATUS_LABELS = { trialing: "Trial", active: "Active", past_due: "Payment due", canceled: "Canceled" } as const;

/** A page on the marketing site (contact, pricing), which lives on the apex. */
function apexHref(path: string) {
  if (typeof window === "undefined") return `https://${apexFromEnv()}${path}`;
  const port = window.location.port ? `:${window.location.port}` : "";
  return `${window.location.protocol}//${apexFromEnv()}${port}${path}`;
}

function capHint(state: CapState | null, cap: number | null) {
  if (cap === null) return "No limit";
  if (!state) return `Limit ${cap.toLocaleString()}`;
  if (state.level === "grace") return `Over by ${state.count - cap}; allowance ends ${formatDate(state.graceEndsAt)}`;
  if (state.level === "over") return `Over the ${cap.toLocaleString()} limit`;
  return `of ${cap.toLocaleString()}`;
}

function capTone(state: CapState | null) {
  if (!state) return undefined;
  if (state.level === "over") return "bad" as const;
  if (state.level === "grace" || state.level === "near") return "warn" as const;
  return undefined;
}

function BillingPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  const allowed = access?.permissions.includes("admin.access") ?? false;
  const billing = useQuery(api.billing.mine, allowed ? {} : "skip");

  if (access === undefined || (allowed && billing === undefined)) {
    return <PageSkeleton variant="settings" label="Loading billing…" />;
  }
  if (!allowed || !billing) {
    return (
      <Alert>
        <AlertTitle>Administration is closed</AlertTitle>
        <AlertDescription>Billing requires the Admin role.</AlertDescription>
      </Alert>
    );
  }

  const contact = (
    <Button asChild variant="outline">
      <a href={apexHref("/contact")} target="_blank" rel="noopener">
        Talk to Nidus
      </a>
    </Button>
  );

  if (billing.legacy) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Billing" description="Your plan, add-ons, and limits." actions={contact} />
        <Alert>
          <AlertTitle>Early access terms</AlertTitle>
          <AlertDescription>
            This company joined before plans existed. It has no limits and keeps every integration it already uses until Nidus moves it
            onto a plan with you. See{" "}
            <a href={apexHref("/pricing")} target="_blank" rel="noopener" className="text-primary hover:underline">
              the plans
            </a>
            .
          </AlertDescription>
        </Alert>
        <NonprofitLine />
      </div>
    );
  }

  const plan = billing.effectivePlan ?? "free";
  const paidPlan = billing.plan ?? plan;
  const interval = billing.interval ?? "month";
  const quote = billing.quote;
  const planGrant = billing.activeGrants.find((grant) => grant.kind === "plan");
  const perPeriod = interval === "year" ? "/ year" : "/ month";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Billing"
        description="Your plan, add-ons, and limits. To change plan or add-ons, talk to Nidus; online checkout is coming."
        actions={contact}
      />

      {billing.assets && (billing.assets.level === "grace" || billing.assets.level === "over") ? (
        <Alert>
          <AlertTitle>{billing.assets.level === "grace" ? "Over your asset limit" : "Time to upgrade"}</AlertTitle>
          <AlertDescription>
            {billing.assets.level === "grace"
              ? `You have ${billing.assets.count.toLocaleString()} assets on a ${billing.assetCap?.toLocaleString()} limit. You can go up to ${billing.assets.graceLimit?.toLocaleString()} until ${formatDate(billing.assets.graceEndsAt)}. Nothing stops working.`
              : `You have ${billing.assets.count.toLocaleString()} assets on a ${billing.assetCap?.toLocaleString()} limit. Asset work carries on; upgrade to keep within your plan.`}
          </AlertDescription>
        </Alert>
      ) : null}

      <StatGrid>
        <StatTile
          label="Plan"
          value={PLANS[plan].label}
          hint={
            planGrant
              ? `Granted by Nidus, ${planGrant.endsAt ? `until ${formatDate(planGrant.endsAt)}` : "no end date"}`
              : billing.status
                ? STATUS_LABELS[billing.status]
                : undefined
          }
        />
        <StatTile
          label="Assets"
          value={billing.assetCount === null ? "—" : billing.assetCount.toLocaleString()}
          hint={capHint(billing.assets, billing.assetCap)}
          tone={capTone(billing.assets)}
        />
        <StatTile
          label="Users"
          value={billing.userCount.toLocaleString()}
          hint={billing.userCap === null ? "No limit" : `of ${billing.userCap}`}
          tone={billing.userCap !== null && !billing.canInvite ? "warn" : undefined}
        />
        <StatTile
          label="Next renewal"
          value={quote?.totalMinor === null || quote === null ? "Custom" : formatPriceMinor(quote.totalMinor)}
          hint={billing.currentPeriodEnd ? `On ${formatDate(billing.currentPeriodEnd)}` : interval === "year" ? "Billed yearly" : "Billed monthly"}
        />
      </StatGrid>

      <Section title="Subscription">
        <DetailList
          items={[
            ["Plan", `${PLANS[paidPlan].label}${paidPlan !== plan ? ` (using ${PLANS[plan].label} while granted)` : ""}`],
            ["Billing", interval === "year" ? "Yearly (ten months for twelve)" : "Monthly"],
            ["Status", billing.status ? STATUS_LABELS[billing.status] : null],
            ...(billing.trialEndsAt ? ([["Trial ends", formatDate(billing.trialEndsAt)]] as Array<[string, string | null]>) : []),
          ]}
        />
      </Section>

      {quote ? (
        <Section title="Next renewal" description="What the next renewal costs. Anything Nidus granted is never charged.">
          <div className="flex flex-col divide-y rounded-lg border text-sm">
            {quote.lines.map((line) => (
              <div key={line.key} className="flex items-center justify-between gap-3 p-3">
                <span>
                  {line.label}
                  {line.coveredBy ? (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {line.coveredBy === "grant" ? "Granted by Nidus" : `Included in ${PLANS[plan].label}`}
                    </span>
                  ) : null}
                </span>
                <span className="tabular-nums">
                  {line.coveredBy && line.listMinor !== null ? <s className="mr-2 text-muted-foreground">{formatPriceMinor(line.listMinor)}</s> : null}
                  {formatPriceMinor(line.chargedMinor)}
                </span>
              </div>
            ))}
            {quote.discountMinor !== null ? (
              <div className="flex items-center justify-between gap-3 p-3 text-emerald-700 dark:text-emerald-400">
                <span>Nonprofit pricing ({quote.nonprofitPercent}% off)</span>
                <span className="tabular-nums">−{formatPriceMinor(quote.discountMinor)}</span>
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-3 p-3 font-medium">
              <span>Total {perPeriod}</span>
              <span className="tabular-nums">{formatPriceMinor(quote.totalMinor)}</span>
            </div>
          </div>
        </Section>
      ) : null}

      <Section
        title="Add-ons"
        description={
          PLANS[plan].includesAllAddons
            ? `${PLANS[plan].label} includes every add-on.`
            : `Each add-on is ${formatPriceMinor(addonPriceMinor("month"))} a month or ${formatPriceMinor(addonPriceMinor("year"))} a year. Business includes all three.`
        }
      >
        <div className="flex flex-col divide-y rounded-lg border">
          {ADDON_KEYS.map((addon) => {
            const on = billing.addons.includes(addon);
            const grant = billing.activeGrants.find((row) => row.kind === "addon" && row.addon === addon);
            return (
              <div key={addon} className="flex flex-wrap items-start justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="font-medium">{ADDONS[addon].label}</p>
                  <p className="text-sm text-muted-foreground">{ADDONS[addon].description}</p>
                </div>
                {on ? (
                  <Badge variant="secondary">
                    {grant
                      ? `Granted by Nidus${grant.endsAt ? ` until ${formatDate(grant.endsAt)}` : ", no end date"}`
                      : PLANS[plan].includesAllAddons
                        ? "Included"
                        : "On"}
                  </Badge>
                ) : (
                  <Badge variant="outline">Off</Badge>
                )}
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="What your plan includes">
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {ENTITLEMENTS.map((key) => (
            <li key={key} className="flex items-center gap-2">
              {billing.entitlements[key] ? (
                <Check aria-hidden className="size-4 text-primary" />
              ) : (
                <Minus aria-hidden className="size-4 text-muted-foreground" />
              )}
              <span className={billing.entitlements[key] ? "" : "text-muted-foreground"}>{ENTITLEMENT_LABELS[key]}</span>
              <span className="sr-only">{billing.entitlements[key] ? "included" : "not included"}</span>
            </li>
          ))}
        </ul>
      </Section>

      {billing.activeGrants.length > 0 ? (
        <Section title="Granted by Nidus">
          <ul className="flex flex-col gap-2 text-sm">
            {billing.activeGrants.map((grant) => (
              <li key={grant.id} className="flex items-center gap-2">
                <Gift aria-hidden className="size-4 text-primary" />
                {grant.label}: {grant.endsAt ? `until ${formatDate(grant.endsAt)}` : "No end date"}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {billing.nonprofit ? (
        <Section title="Nonprofit pricing">
          <p className="flex items-center gap-2 text-sm">
            <HeartHandshake aria-hidden className="size-4 text-primary" />
            {billing.nonprofit.expired
              ? "Nonprofit pricing has expired. Contact Nidus to verify again before your next renewal."
              : `Nonprofit pricing: ${billing.nonprofit.percent}% off${billing.nonprofit.expiresAt ? `, verified until ${formatDate(billing.nonprofit.expiresAt)}` : ""}.`}
          </p>
        </Section>
      ) : (
        <NonprofitLine />
      )}
    </div>
  );
}

function NonprofitLine() {
  return (
    <p className="text-sm text-muted-foreground">
      Nonprofit?{" "}
      <a href={apexHref("/contact")} target="_blank" rel="noopener" className="text-primary hover:underline">
        Contact us
      </a>{" "}
      and we will set up nonprofit pricing.
    </p>
  );
}
