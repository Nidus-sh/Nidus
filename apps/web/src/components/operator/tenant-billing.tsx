import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import {
  ADDON_KEYS,
  ADDONS,
  addonsPurchasable,
  BILLING_STATUSES,
  formatPriceMinor,
  GRANT_PRESET_DAYS,
  NONPROFIT_PERCENT_MAX,
  NONPROFIT_PERCENT_MIN,
  PLAN_KEYS,
  PLANS,
  readConvexError,
  TAX_EXEMPT_KINDS,
  TAX_EXEMPT_LABELS,
  type AddonKey,
  type BillingInterval,
  type BillingStatus,
  type PlanKey,
  type TaxExemptKind,
} from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { CheckField } from "~/components/check-field";
import { OptionSelect } from "~/components/option-select";
import { ConfirmDialog } from "~/components/operator/confirm-dialog";
import { formatWhen } from "~/components/operator/format";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Skeleton } from "~/components/ui/skeleton";
import { Textarea } from "~/components/ui/textarea";
import { INVOICE_ACCEPT, invoiceFileError, postInvoiceFile } from "~/lib/invoice-file";

const DAY = 24 * 60 * 60 * 1000;
const STATUS_LABELS: Record<BillingStatus, string> = { trialing: "Trial", active: "Active", past_due: "Payment due", canceled: "Canceled" };

/** `YYYY-MM-DD` from an `<input type="date">` to the end of that local day. */
function dayToTime(day: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const time = new Date(`${day}T23:59:59`).getTime();
  return Number.isFinite(time) ? time : null;
}

function timeToDay(time: number | null) {
  if (time === null) return "";
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function shortDate(time: number | null) {
  return time === null ? "No end date" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(time);
}

function readCap(text: string): number | null | "invalid" {
  const trimmed = text.trim();
  if (!trimmed) return null;
  return /^\d+$/.test(trimmed) && Number(trimmed) >= 1 ? Number(trimmed) : "invalid";
}

type Dialog = "plan" | "nonprofit" | "removeNonprofit" | "grant" | "tax" | "removeTax" | { removeGrant: Id<"billingGrants">; label: string } | null;

export function TenantBillingPanel({ slug, readOnly }: { slug: string; readOnly: boolean }) {
  const view = useQuery(api.billing.operatorView, { slug });
  const [dialog, setDialog] = useState<Dialog>(null);
  const [pending, setPending] = useState(false);

  if (view === undefined) return <Skeleton className="h-64 rounded-lg" />;

  async function run(work: () => Promise<void>) {
    setPending(true);
    try {
      await work();
      setDialog(null);
    } catch (caught) {
      toast.error(readConvexError(caught, "That change failed."));
    } finally {
      setPending(false);
    }
  }

  const effective = view.effectivePlan;
  const quote = view.quote;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Plan"
          description={
            view.legacy
              ? "Legacy terms: no billing row, no caps, and the integrations it already had. Choose a plan to move it."
              : effective !== view.plan
                ? `Paying for ${PLANS[view.plan ?? "free"].label}; using ${PLANS[effective ?? "free"].label} while a grant lasts.`
                : PLANS[effective ?? "free"].summary
          }
          action={
            readOnly ? null : (
              <Button type="button" size="sm" variant="outline" onClick={() => setDialog("plan")}>
                {view.legacy ? "Choose plan" : "Edit plan"}
              </Button>
            )
          }
        >
          {view.legacy ? (
            <Row label="Terms" value="Legacy (unlimited)" />
          ) : (
            <>
              <Row label="Plan" value={`${PLANS[view.plan ?? "free"].label}${view.interval === "year" ? " · yearly" : " · monthly"}`} />
              <Row label="Status" value={view.status ? STATUS_LABELS[view.status] : "—"} />
              {view.trialEndsAt ? <Row label="Trial ends" value={shortDate(view.trialEndsAt)} /> : null}
              <Row label="Renews" value={view.currentPeriodEnd ? shortDate(view.currentPeriodEnd) : "Not set"} />
              <Row label="Add-ons" value={view.addons.length ? view.addons.map((addon) => ADDONS[addon].label).join(", ") : "None"} />
              <Row label="Asset cap" value={view.assetCap === null ? "No cap" : view.assetCap.toLocaleString()} />
              <Row label="User cap" value={view.userCap === null ? "No cap" : String(view.userCap)} />
              <Row
                label="Usage"
                value={`${view.assetCount ?? "—"} assets${view.assets && view.assets.level !== "ok" && view.assets.level !== "none" ? ` (${view.assets.level})` : ""} · ${view.userCount} users`}
              />
            </>
          )}
        </Panel>

        <Panel title="Next renewal" description="List prices; grants are never charged.">
          {quote ? (
            <>
              {quote.lines.map((line) => (
                <Row
                  key={line.key}
                  label={line.label}
                  value={`${formatPriceMinor(line.chargedMinor)}${line.coveredBy ? ` (${line.coveredBy === "grant" ? "granted" : "included"})` : ""}`}
                />
              ))}
              {quote.discountMinor !== null ? <Row label={`Nonprofit ${quote.nonprofitPercent}%`} value={`−${formatPriceMinor(quote.discountMinor)}`} /> : null}
              <Row label={`Total / ${quote.interval}`} value={formatPriceMinor(quote.totalMinor)} />
            </>
          ) : (
            <p className="text-muted-foreground">Nothing is billed on legacy terms.</p>
          )}
        </Panel>

        {view.nonprofitEnabled || view.nonprofitDetail ? (
          <Panel
            title="Nonprofit pricing"
            description={
              view.nonprofitEnabled
                ? `Set by support after checking eligibility outside Nidus. Platform default ${view.nonprofitDefaultPercent}%.`
                : "Off. This old record prices nothing and is not sent to Stripe; remove it to clean up."
            }
            action={
              readOnly || view.legacy ? null : (
                <div className="flex gap-2">
                  {view.nonprofitDetail ? (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setDialog("removeNonprofit")}>
                      Remove
                    </Button>
                  ) : null}
                  {view.nonprofitEnabled ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => setDialog("nonprofit")}>
                      {view.nonprofit ? "Edit" : "Turn on"}
                    </Button>
                  ) : null}
                </div>
              )
            }
          >
            {view.nonprofit && view.nonprofitDetail ? (
              <>
                <Row label="Discount" value={`${view.nonprofit.percent}%${view.nonprofit.usesDefault ? " (platform default)" : ""}`} />
                <Row
                  label="Verified until"
                  value={view.nonprofit.expiresAt ? `${shortDate(view.nonprofit.expiresAt)}${view.nonprofit.expired ? " (expired)" : ""}` : "No expiry"}
                />
                <Row label="Note" value={view.nonprofitDetail.note} />
                <Row label="Set" value={`${view.nonprofitDetail.setBy} · ${formatWhen(view.nonprofitDetail.setAt)}`} />
              </>
            ) : view.nonprofitDetail ? (
              <>
                <Row label="Note" value={view.nonprofitDetail.note} />
                <Row label="Set" value={`${view.nonprofitDetail.setBy} · ${formatWhen(view.nonprofitDetail.setAt)}`} />
              </>
            ) : (
              <p className="text-muted-foreground">{view.legacy ? "Choose a plan first." : "Off."}</p>
            )}
          </Panel>
        ) : null}

        <Panel
          title="Grants"
          description="Free plans or add-ons from Nidus. A grant wins over the subscription while it lasts."
          action={
            readOnly || view.legacy ? null : (
              <Button type="button" size="sm" variant="outline" onClick={() => setDialog("grant")}>
                Grant
              </Button>
            )
          }
        >
          {view.grants.length === 0 ? (
            <p className="text-muted-foreground">{view.legacy ? "Choose a plan first." : "No grants."}</p>
          ) : (
            <ul className="flex flex-col divide-y">
              {view.grants.map((grant) => (
                <li key={grant.id} className="flex flex-wrap items-start justify-between gap-2 py-2 first:pt-0">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {grant.label}{" "}
                      <Badge variant={grant.active ? "secondary" : "outline"}>
                        {grant.active ? (grant.endsAt ? `Until ${shortDate(grant.endsAt)}` : "Permanent") : grant.closeReason === "expired" ? "Ended" : "Removed"}
                      </Badge>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {grant.reason} · {grant.grantedBy}, {formatWhen(grant.grantedAt)}
                      {grant.closedAt ? ` · closed ${formatWhen(grant.closedAt)}${grant.closedBy ? ` by ${grant.closedBy}` : ""}` : ""}
                    </p>
                  </div>
                  {grant.active && !readOnly ? (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setDialog({ removeGrant: grant.id, label: grant.label })}>
                      Remove
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Payments"
          description={view.stripe ? "Stripe owns the plan once a company pays; its webhook updates this page." : "Not paying through Stripe."}
        >
          {view.stripe ? (
            <>
              <Row label="Customer" value={view.stripe.customerId} href={stripeLink(view.stripe.livemode, `customers/${view.stripe.customerId}`)} />
              <Row
                label="Subscription"
                value={view.stripe.subscriptionId ? `${view.stripe.subscriptionId} · ${view.stripe.status ?? "unknown"}` : "None"}
                href={view.stripe.subscriptionId ? stripeLink(view.stripe.livemode, `subscriptions/${view.stripe.subscriptionId}`) : undefined}
              />
              {view.payment.cancelAtPeriodEnd ? <Row label="Cancels" value={shortDate(view.currentPeriodEnd)} /> : null}
              <Row label="Last sync" value={view.stripe.syncedAt ? formatWhen(view.stripe.syncedAt) : "Not yet"} />
            </>
          ) : (
            <p className="text-muted-foreground">{view.legacy ? "Legacy terms." : "The company has not checked out yet."}</p>
          )}
        </Panel>

        {view.taxExemptEnabled || view.taxExemptDetail ? (
        <Panel
          title="Tax exemption"
          description={
            view.taxExemptEnabled
              ? "Support only. Record the certificate after checking it; Stripe then charges no tax. Removal or expiry puts tax back."
              : "Off while Stripe is the seller of record (Managed Payments). This old record is not sent to Stripe; remove it to clean up."
          }
          action={
            readOnly || view.legacy ? null : (
              <div className="flex gap-2">
                {view.taxExemptDetail ? (
                  <Button type="button" size="sm" variant="ghost" onClick={() => setDialog("removeTax")}>
                    Remove
                  </Button>
                ) : null}
                {view.taxExemptEnabled ? (
                  <Button type="button" size="sm" variant="outline" onClick={() => setDialog("tax")}>
                    {view.taxExemptDetail ? "Edit" : "Mark exempt"}
                  </Button>
                ) : null}
              </div>
            )
          }
        >
          {view.taxExemptDetail ? (
            <>
              <Row label="Type" value={TAX_EXEMPT_LABELS[view.taxExemptDetail.kind]} />
              <Row label="Certificate" value={`${view.taxExemptDetail.certificateNumber} · ${view.taxExemptDetail.region}`} />
              <Row label="Expires" value={view.taxExemptDetail.expiresAt ? shortDate(view.taxExemptDetail.expiresAt) : "Does not expire"} />
              <Row
                label="File"
                value={view.taxExemptDetail.fileUrl ? (view.taxExemptDetail.fileName ?? "Certificate") : "None attached"}
                href={view.taxExemptDetail.fileUrl ?? undefined}
              />
              <Row label="Set" value={`${view.taxExemptDetail.setBy} · ${formatWhen(view.taxExemptDetail.setAt)}`} />
            </>
          ) : (
            <p className="text-muted-foreground">{view.legacy ? "Choose a plan first." : "Not exempt. Tax is worked out by Stripe Tax."}</p>
          )}
        </Panel>
        ) : null}
      </div>

      {dialog === "tax" ? <TaxExemptDialog slug={slug} view={view} pending={pending} onClose={() => setDialog(null)} run={run} /> : null}
      {dialog === "plan" ? (
        <PlanDialog slug={slug} view={view} pending={pending} onClose={() => setDialog(null)} run={run} />
      ) : null}
      {dialog === "nonprofit" ? (
        <NonprofitDialog slug={slug} view={view} pending={pending} onClose={() => setDialog(null)} run={run} />
      ) : null}
      {dialog === "grant" ? <GrantDialog slug={slug} pending={pending} onClose={() => setDialog(null)} run={run} /> : null}
      <RemoveDialogs slug={slug} dialog={dialog} pending={pending} onClose={() => setDialog(null)} run={run} />
    </div>
  );
}

type View = NonNullable<ReturnType<typeof useQuery<typeof api.billing.operatorView>>>;
type DialogProps = { slug: string; pending: boolean; onClose: () => void; run: (work: () => Promise<void>) => Promise<void> };

function PlanDialog({ slug, view, pending, onClose, run }: DialogProps & { view: View }) {
  const setPlanMutation = useMutation(api.billing.setPlan);
  const [plan, setPlan] = useState<PlanKey>(view.plan ?? "starter");
  const [interval, setBillingInterval] = useState<BillingInterval>(view.interval ?? "month");
  const [status, setStatus] = useState<BillingStatus>(view.status ?? "active");
  const [addons, setAddons] = useState<Set<AddonKey>>(
    new Set(view.legacy ? (view.legacySso ? ["entra"] : []) : view.paidAddons),
  );
  const [trialEnds, setTrialEnds] = useState(timeToDay(view.trialEndsAt ?? Date.now() + 14 * DAY));
  const [renews, setRenews] = useState(timeToDay(view.currentPeriodEnd));
  const [assetCap, setAssetCap] = useState(view.customAssetCap === null ? "" : String(view.customAssetCap));
  const [userCap, setUserCap] = useState(view.customUserCap === null ? "" : String(view.customUserCap));
  const losesSso = view.entitlements.sso && plan !== "business" && plan !== "enterprise" && !addons.has("entra");

  return (
    <ConfirmDialog
      open
      title={view.legacy ? "Move onto a plan" : "Edit plan"}
      description="Writes the subscription and a platform audit event. No payment is taken yet; this is what a renewal will charge."
      confirmLabel="Save plan"
      pending={pending}
      onOpenChange={(open) => (open ? undefined : onClose())}
      onConfirm={() =>
        void run(async () => {
          const customAssetCap = plan === "enterprise" ? readCap(assetCap) : null;
          const customUserCap = plan === "enterprise" ? readCap(userCap) : null;
          if (customAssetCap === "invalid" || customUserCap === "invalid") throw new Error("Caps are empty or a whole number.");
          const trialEndsAt = status === "trialing" ? dayToTime(trialEnds) : null;
          if (status === "trialing" && trialEndsAt === null) throw new Error("Choose when the trial ends.");
          await setPlanMutation({
            slug,
            plan,
            interval,
            status,
            addons: addonsPurchasable(plan) ? [...addons] : [],
            trialEndsAt,
            currentPeriodEnd: renews ? dayToTime(renews) : null,
            customAssetCap,
            customUserCap,
          });
          toast.success("Plan saved.");
        })
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="billing-plan">Plan</FieldLabel>
          <OptionSelect
            id="billing-plan"
            value={plan}
            onValueChange={(next) => setPlan(next as PlanKey)}
            options={PLAN_KEYS.map((key) => ({
              value: key,
              label: `${PLANS[key].label} · ${formatPriceMinor(PLANS[key].monthlyMinor)}${PLANS[key].monthlyMinor ? "/mo" : ""}`,
            }))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="billing-interval">Billing</FieldLabel>
          <OptionSelect
            id="billing-interval"
            value={interval}
            onValueChange={(next) => setBillingInterval(next as BillingInterval)}
            options={[
              { value: "month", label: "Monthly" },
              { value: "year", label: "Yearly (10 × monthly)" },
            ]}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="billing-status">Status</FieldLabel>
          <OptionSelect
            id="billing-status"
            value={status}
            onValueChange={(next) => setStatus(next as BillingStatus)}
            options={BILLING_STATUSES.map((key) => ({ value: key, label: STATUS_LABELS[key] }))}
          />
        </Field>
        {status === "trialing" ? (
          <Field>
            <FieldLabel htmlFor="billing-trial">Trial ends</FieldLabel>
            <Input id="billing-trial" type="date" value={trialEnds} onChange={(event) => setTrialEnds(event.target.value)} />
          </Field>
        ) : (
          <Field>
            <FieldLabel htmlFor="billing-renews">Renews on</FieldLabel>
            <Input id="billing-renews" type="date" value={renews} onChange={(event) => setRenews(event.target.value)} />
          </Field>
        )}
      </div>
      {addonsPurchasable(plan) ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">Add-ons</p>
          {ADDON_KEYS.map((addon) => (
            <CheckField
              key={addon}
              id={`billing-addon-${addon}`}
              label={`${ADDONS[addon].label} (${ADDONS[addon].description.toLowerCase().replace(/\.$/, "")})`}
              checked={addons.has(addon)}
              onCheckedChange={(checked) =>
                setAddons((current) => {
                  const next = new Set(current);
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
      {plan === "enterprise" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="billing-asset-cap">Asset cap</FieldLabel>
            <Input id="billing-asset-cap" inputMode="numeric" placeholder="No cap" value={assetCap} onChange={(event) => setAssetCap(event.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="billing-user-cap">User cap</FieldLabel>
            <Input id="billing-user-cap" inputMode="numeric" placeholder="No cap" value={userCap} onChange={(event) => setUserCap(event.target.value)} />
          </Field>
        </div>
      ) : null}
      {view.payment.subscribed ? (
        <p className="text-sm text-amber-600 dark:text-amber-400">
          This company pays through Stripe. The next Stripe update overwrites plan, add-ons and status; change the subscription in Stripe or
          let the company change it in Billing.
        </p>
      ) : null}
      {losesSso ? (
        <p className="text-sm text-amber-600 dark:text-amber-400">
          Without the Entra add-on this company loses Microsoft sign-in, directory sync, and Intune. If SSO is configured, people go back to
          password sign-in.
        </p>
      ) : null}
    </ConfirmDialog>
  );
}

function NonprofitDialog({ slug, view, pending, onClose, run }: DialogProps & { view: View }) {
  const setNonprofit = useMutation(api.billing.setNonprofit);
  const [percent, setPercent] = useState(view.nonprofitDetail?.percent === null || !view.nonprofitDetail ? "" : String(view.nonprofitDetail.percent));
  const [expires, setExpires] = useState(timeToDay(view.nonprofit?.expiresAt ?? null));
  const [note, setNote] = useState(view.nonprofitDetail?.note ?? "");
  return (
    <ConfirmDialog
      open
      title="Nonprofit pricing"
      description="Changes apply from the next renewal, never mid-term. The note is internal and never shown to the company. Writes a platform audit event."
      confirmLabel="Save"
      pending={pending}
      onOpenChange={(open) => (open ? undefined : onClose())}
      onConfirm={() =>
        void run(async () => {
          const trimmed = percent.trim();
          const value = trimmed ? Number(trimmed) : null;
          if (value !== null && !Number.isInteger(value)) throw new Error("The discount is a whole percentage.");
          await setNonprofit({ slug, percent: value, expiresAt: expires ? dayToTime(expires) : null, note });
          toast.success("Nonprofit pricing saved.");
        })
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="nonprofit-percent">Discount %</FieldLabel>
          <Input
            id="nonprofit-percent"
            inputMode="numeric"
            placeholder={`${view.nonprofitDefaultPercent} (default)`}
            value={percent}
            onChange={(event) => setPercent(event.target.value)}
          />
          <FieldDescription>
            {NONPROFIT_PERCENT_MIN}–{NONPROFIT_PERCENT_MAX}. Empty uses the platform default.
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="nonprofit-expires">Verified until (optional)</FieldLabel>
          <Input id="nonprofit-expires" type="date" value={expires} onChange={(event) => setExpires(event.target.value)} />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="nonprofit-note">Internal note</FieldLabel>
        <Textarea
          id="nonprofit-note"
          rows={3}
          placeholder="Registration number and how eligibility was verified"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </Field>
    </ConfirmDialog>
  );
}

function GrantDialog({ slug, pending, onClose, run }: DialogProps) {
  const addGrant = useMutation(api.billing.addGrant);
  const [item, setItem] = useState<string>("plan:business");
  const [length, setLength] = useState<string>("30");
  const [custom, setCustom] = useState(timeToDay(Date.now() + 60 * DAY));
  const [reason, setReason] = useState("");
  const options = [
    ...PLAN_KEYS.filter((key) => key !== "free").map((key) => ({ value: `plan:${key}`, label: `${PLANS[key].label} plan` })),
    ...ADDON_KEYS.map((key) => ({ value: `addon:${key}`, label: `${ADDONS[key].label} add-on` })),
  ];
  return (
    <ConfirmDialog
      open
      title="Grant for free"
      description="The company is never charged for what a grant covers. When a timed grant ends or is removed it falls back to what it pays for, with nothing deleted; the owner is emailed 7 days before a timed grant ends. Writes a platform audit event."
      confirmLabel="Grant"
      pending={pending}
      onOpenChange={(open) => (open ? undefined : onClose())}
      onConfirm={() =>
        void run(async () => {
          const [kind, key] = item.split(":") as ["plan" | "addon", string];
          const endsAt =
            length === "permanent" ? null : length === "custom" ? dayToTime(custom) : Date.now() + Number(length) * DAY;
          if (length === "custom" && endsAt === null) throw new Error("Choose an end date.");
          await addGrant({
            slug,
            kind,
            ...(kind === "plan" ? { plan: key as PlanKey } : { addon: key as AddonKey }),
            endsAt,
            reason,
          });
          toast.success("Grant added.");
        })
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="grant-item">What</FieldLabel>
          <OptionSelect id="grant-item" value={item} onValueChange={setItem} options={options} />
        </Field>
        <Field>
          <FieldLabel htmlFor="grant-length">For</FieldLabel>
          <OptionSelect
            id="grant-length"
            value={length}
            onValueChange={setLength}
            options={[
              ...GRANT_PRESET_DAYS.map((days) => ({ value: String(days), label: `${days} days` })),
              { value: "custom", label: "Until a date" },
              { value: "permanent", label: "Permanently" },
            ]}
          />
        </Field>
        {length === "custom" ? (
          <Field>
            <FieldLabel htmlFor="grant-ends">Ends on</FieldLabel>
            <Input id="grant-ends" type="date" value={custom} onChange={(event) => setCustom(event.target.value)} />
          </Field>
        ) : null}
      </div>
      <Field>
        <FieldLabel htmlFor="grant-reason">Reason</FieldLabel>
        <Input id="grant-reason" placeholder="Pilot, partner, make-good…" value={reason} onChange={(event) => setReason(event.target.value)} />
      </Field>
    </ConfirmDialog>
  );
}

function RemoveDialogs({ slug, dialog, pending, onClose, run }: DialogProps & { dialog: Dialog }) {
  const removeNonprofit = useMutation(api.billing.removeNonprofit);
  const removeGrant = useMutation(api.billing.removeGrant);
  const removeTax = useMutation(api.billingTax.removeTaxExempt);
  const grant = typeof dialog === "object" && dialog !== null ? dialog : null;
  return (
    <>
      <ConfirmDialog
        open={dialog === "removeNonprofit"}
        title="Remove nonprofit pricing?"
        description="The discount stops at the next renewal; the current term is not changed. Writes a platform audit event."
        confirmLabel="Remove"
        destructive
        pending={pending}
        onOpenChange={(open) => (open ? undefined : onClose())}
        onConfirm={() =>
          void run(async () => {
            await removeNonprofit({ slug });
            toast.success("Nonprofit pricing removed.");
          })
        }
      />
      <ConfirmDialog
        open={dialog === "removeTax"}
        title="Remove the tax exemption?"
        description="Stripe charges tax again from the next invoice. The certificate file stays on record. Writes a platform audit event."
        confirmLabel="Remove"
        destructive
        pending={pending}
        onOpenChange={(open) => (open ? undefined : onClose())}
        onConfirm={() =>
          void run(async () => {
            await removeTax({ slug });
            toast.success("Tax exemption removed.");
          })
        }
      />
      <ConfirmDialog
        open={grant !== null}
        title={`Remove the ${grant?.label ?? "grant"}?`}
        description="Effective immediately. The company falls back to what it pays for, with the usual soft caps and nothing deleted. Writes a platform audit event."
        confirmLabel="Remove grant"
        destructive
        pending={pending}
        onOpenChange={(open) => (open ? undefined : onClose())}
        onConfirm={() =>
          void run(async () => {
            if (!grant) return;
            await removeGrant({ grantId: grant.removeGrant });
            toast.success("Grant removed.");
          })
        }
      />
    </>
  );
}

function Panel({ title, description, action, children }: { title: string; description?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border bg-card p-4 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-medium">{title}</h3>
          {description ? <p className="text-muted-foreground">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Row({ label, value, href }: { label: string; value: string; href?: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className="min-w-0 text-right break-all text-primary hover:underline">
          {value}
        </a>
      ) : (
        <span className="text-right break-words">{value}</span>
      )}
    </div>
  );
}

function stripeLink(livemode: boolean, path: string) {
  return `https://dashboard.stripe.com/${livemode ? "" : "test/"}${path}`;
}

function TaxExemptDialog({ slug, view, pending, onClose, run }: DialogProps & { view: View }) {
  const setTaxExempt = useMutation(api.billingTax.setTaxExempt);
  const uploadUrl = useMutation(api.billingTax.certificateUploadUrl);
  const current = view.taxExemptDetail;
  const [kind, setKind] = useState<TaxExemptKind>(current?.kind ?? "exempt");
  const [number, setNumber] = useState(current?.certificateNumber ?? "");
  const [region, setRegion] = useState(current?.region ?? "");
  const [expires, setExpires] = useState(timeToDay(current?.expiresAt ?? null));
  const [file, setFile] = useState<File | null>(null);
  return (
    <ConfirmDialog
      open
      title="Tax exemption"
      description="Only after support has checked the certificate. Saving sets the Stripe customer to tax exempt; the company sees that it is exempt, never the certificate. Writes a platform audit event."
      confirmLabel="Save"
      pending={pending}
      onOpenChange={(open) => (open ? undefined : onClose())}
      onConfirm={() =>
        void run(async () => {
          let certificate: string | null = null;
          if (file) {
            const problem = invoiceFileError(file);
            if (problem) throw new Error(problem.replace("Invoices", "Certificates").replace("That invoice", "That file"));
            const { uploadUrl: url } = await uploadUrl({ slug });
            certificate = await postInvoiceFile(file, url);
          }
          await setTaxExempt({
            slug,
            kind,
            certificateNumber: number,
            region,
            expiresAt: expires ? dayToTime(expires) : null,
            certificate,
            fileName: file?.name,
          });
          toast.success("Tax exemption saved.");
        })
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="tax-kind">Type</FieldLabel>
          <OptionSelect
            id="tax-kind"
            value={kind}
            onValueChange={(next) => setKind(next as TaxExemptKind)}
            options={TAX_EXEMPT_KINDS.map((key) => ({ value: key, label: TAX_EXEMPT_LABELS[key] }))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="tax-number">Certificate number</FieldLabel>
          <Input id="tax-number" value={number} onChange={(event) => setNumber(event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="tax-region">State or country</FieldLabel>
          <Input id="tax-region" placeholder="Texas, Ontario, Germany…" value={region} onChange={(event) => setRegion(event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="tax-expires">Expires (optional)</FieldLabel>
          <Input id="tax-expires" type="date" value={expires} onChange={(event) => setExpires(event.target.value)} />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="tax-file">Certificate file{current?.fileUrl ? " (replaces the one on file)" : ""}</FieldLabel>
        <Input id="tax-file" type="file" accept={INVOICE_ACCEPT} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        <FieldDescription>PDF or image, up to 25 MB. Stored encrypted in R2.</FieldDescription>
      </Field>
    </ConfirmDialog>
  );
}
