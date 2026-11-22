import { api } from "@itam/convex/api";
import {
  ADDON_KEYS,
  ADDONS,
  addonPriceMinor,
  addonsPurchasable,
  assetOverageMinor,
  CHECKOUT_PLANS,
  formatPriceMinor,
  isCheckoutPlan,
  planPriceMinor,
  PLANS,
  priceQuote,
  readConvexError,
  type AddonKey,
  type BillingInterval,
  type CheckoutPlan,
  type PlanKey,
} from "@itam/shared";
import { useAction } from "convex/react";
import { Check } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckField } from "~/components/check-field";
import { ConfirmDialog } from "~/components/operator/confirm-dialog";
import { Button } from "~/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";

type Current = {
  plan: PlanKey | null;
  interval: BillingInterval | null;
  paidAddons: AddonKey[];
  subscribed: boolean;
  canceled: boolean;
  /** Percent off at the next charge, already checked for expiry. */
  nonprofitPercent: number | null;
};

function capLine(plan: CheckoutPlan) {
  const details = PLANS[plan];
  const assets = details.assetCap === null ? "No asset limit" : `${details.assetCap.toLocaleString()} assets`;
  const users = details.userCap === null ? "unlimited users" : `${details.userCap} users`;
  const extra = assetOverageMinor(plan, "month");
  return `${assets}, ${users}${extra === null ? "" : `, then ${formatPriceMinor(extra)}/mo per extra asset`}`;
}

/**
 * Admin → Billing's plan chooser (#98). With no live subscription it opens
 * Stripe Checkout; with one it changes the subscription in place, prorated.
 */
export function BillingPlanPicker({ current }: { current: Current }) {
  const choosePlan = useAction(api.stripe.choosePlan);
  const [plan, setPlan] = useState<CheckoutPlan>(current.plan && isCheckoutPlan(current.plan) ? current.plan : "team");
  const [interval, setBillingInterval] = useState<BillingInterval>(current.interval ?? "month");
  const [addons, setAddons] = useState<Set<AddonKey>>(new Set(current.paidAddons));
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);

  const chosenAddons = addonsPurchasable(plan) ? ADDON_KEYS.filter((addon) => addons.has(addon)) : [];
  const quote = useMemo(
    () =>
      priceQuote(
        {
          plan,
          interval,
          addons: chosenAddons,
          status: "active",
          nonprofit: current.nonprofitPercent === null ? null : { percent: current.nonprofitPercent, expiresAt: null },
        },
        [],
        { now: Date.now() },
      ),
    // chosenAddons is derived from plan and addons.
    [plan, interval, addons, current.nonprofitPercent],
  );
  const unchanged =
    current.subscribed &&
    !current.canceled &&
    current.plan === plan &&
    current.interval === interval &&
    ADDON_KEYS.every((addon) => current.paidAddons.includes(addon) === chosenAddons.includes(addon));

  async function submit() {
    setPending(true);
    try {
      const result = await choosePlan({ plan, interval, addons: chosenAddons });
      if (result.kind === "checkout") {
        window.location.assign(result.url);
        return;
      }
      toast.success("Plan changed. Stripe prorates the difference on your next invoice.");
      setConfirming(false);
    } catch (caught) {
      toast.error(readConvexError(caught, "That did not go through. Try again."));
    } finally {
      setPending(false);
    }
  }

  const per = interval === "year" ? "/ year" : "/ month";

  return (
    <div className="flex flex-col gap-4">
      <ToggleGroup
        type="single"
        variant="outline"
        value={interval}
        onValueChange={(value) => value && setBillingInterval(value as BillingInterval)}
        className="w-fit"
        aria-label="Billing period"
      >
        <ToggleGroupItem value="month">Monthly</ToggleGroupItem>
        <ToggleGroupItem value="year">Yearly (2 months free)</ToggleGroupItem>
      </ToggleGroup>

      <div role="radiogroup" aria-label="Plan" className="grid gap-3 sm:grid-cols-3">
        {CHECKOUT_PLANS.map((key) => {
          const selected = key === plan;
          const isCurrent = current.subscribed && !current.canceled && current.plan === key;
          return (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setPlan(key)}
              className={cn(
                "flex flex-col gap-1 rounded-lg border p-4 text-left text-sm transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                selected ? "border-primary bg-primary/5" : "hover:bg-muted/50",
              )}
            >
              <span className="flex items-center justify-between gap-2 font-medium">
                {PLANS[key].label}
                {selected ? <Check aria-hidden className="size-4 text-primary" /> : null}
              </span>
              <span className="text-lg font-semibold tabular-nums">
                {formatPriceMinor(planPriceMinor(key, interval))}
                <span className="text-sm font-normal text-muted-foreground"> {per}</span>
              </span>
              <span className="text-muted-foreground">{capLine(key)}</span>
              <span className="text-muted-foreground">{PLANS[key].summary}</span>
              {isCurrent ? <span className="text-xs font-medium text-primary">Your plan</span> : null}
            </button>
          );
        })}
      </div>

      {addonsPurchasable(plan) ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">Add-ons</p>
          {ADDON_KEYS.map((addon) => (
            <CheckField
              key={addon}
              id={`checkout-addon-${addon}`}
              label={
                <span>
                  {ADDONS[addon].label}{" "}
                  <span className="text-muted-foreground">
                    ({formatPriceMinor(addonPriceMinor(interval))} {per})
                  </span>
                </span>
              }
              checked={addons.has(addon)}
              onCheckedChange={(checked) =>
                setAddons((existing) => {
                  const next = new Set(existing);
                  if (checked) next.add(addon);
                  else next.delete(addon);
                  return next;
                })
              }
            />
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{PLANS[plan].label} includes every add-on.</p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm">
        <div>
          <p className="font-medium tabular-nums">
            {formatPriceMinor(quote.totalMinor)} {per}
            {quote.discountMinor ? <span className="ml-2 font-normal text-emerald-700 dark:text-emerald-400">{quote.nonprofitPercent}% nonprofit pricing</span> : null}
          </p>
          <p className="text-muted-foreground">Plus sales tax or VAT where it applies, worked out at checkout.</p>
        </div>
        <Button type="button" disabled={pending || unchanged} onClick={() => (current.subscribed ? setConfirming(true) : void submit())}>
          {unchanged ? "Your current plan" : current.subscribed ? "Change plan" : pending ? "Opening checkout…" : "Continue to payment"}
        </Button>
      </div>
      {!current.subscribed ? (
        <p className="text-xs text-muted-foreground">
          You pay on a secure checkout page run by Link (Stripe), the seller of record, and come back here when it is done. Receipts come from
          Link.
        </p>
      ) : null}

      <ConfirmDialog
        open={confirming}
        title={`Change to ${PLANS[plan].label}?`}
        description="The change applies now. Stripe credits the unused part of your current plan and charges the difference on your next invoice."
        confirmLabel="Change plan"
        pending={pending}
        onOpenChange={setConfirming}
        onConfirm={() => void submit()}
      />
    </div>
  );
}
