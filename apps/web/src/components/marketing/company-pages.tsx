import { Link } from "@tanstack/react-router";
import { useSignupOpen } from "~/lib/signup-cta";
import {
  ArrowRight,
  Building2,
  Check,
  Fingerprint,
  History,
  KeyRound,
  Layers,
  LifeBuoy,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Palette,
  Send,
  ShieldCheck,
  Timer,
  UserCog,
  Users,
  Wrench,
} from "lucide-react";
import {
  ADDON_KEYS,
  ADDON_MONTHLY_MINOR,
  ADDON_YEARLY_MINOR,
  ADDONS,
  addonsPurchasable,
  assetOverageMinor,
  CAP_GRACE_DAYS,
  CAP_GRACE_RATIO,
  CAP_WARN_RATIO,
  ENTITLEMENT_LABELS,
  entitlementAvailability,
  entitlementSource,
  formatPriceMinor,
  PLAN_KEYS,
  planPriceMinor,
  SIGNUP_TRIAL_DAYS,
  PLANS,
  type Entitlement,
  type PlanKey,
  YEARLY_MONTHS,
} from "@itam/shared";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Textarea } from "~/components/ui/textarea";
import { MarketingLayout } from "~/components/marketing/site-header";
import { TenantMock } from "~/components/marketing/mocks";
import { CheckList, CtaBand, Faq, FeatureCard, PageHero, Section, Split, type IconType } from "~/components/marketing/sections";
import { CONTACT_EMAIL, TAGLINE } from "~/lib/seo";

/* ----------------------------------- pricing ----------------------------------- */

/** "A, B and C", for copy built from the catalog. */
function listWords(items: readonly string[]) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const ADDON_PRICE_TEXT = `${formatPriceMinor(ADDON_MONTHLY_MINOR)} a month or ${formatPriceMinor(ADDON_YEARLY_MINOR)} a year`;
const ADDON_PLAN_LABELS = PLAN_KEYS.filter(addonsPurchasable).map((plan) => PLANS[plan].label);
const ADDON_INCLUDED_LABELS = PLAN_KEYS.filter((plan) => PLANS[plan].includesAllAddons).map((plan) => PLANS[plan].label);
const CAP_WARN_PERCENT = Math.round(CAP_WARN_RATIO * 100);
const CAP_GRACE_PERCENT = Math.round(CAP_GRACE_RATIO * 100);
/** Plans that pay per extra asset, with the monthly price: "Starter $0.25, Team $0.15 and Business $0.10". */
const OVERAGE_PLANS = PLAN_KEYS.filter((plan) => assetOverageMinor(plan, "month") !== null);
const OVERAGE_PRICE_TEXT = listWords(OVERAGE_PLANS.map((plan) => `${PLANS[plan].label} ${formatPriceMinor(assetOverageMinor(plan, "month"))}`));

function overageCell(plan: PlanKey) {
  const minor = assetOverageMinor(plan, "month");
  if (minor !== null) return `${formatPriceMinor(minor)}/mo each`;
  return plan === "enterprise" ? "Custom" : "Upgrade";
}

function limitLabel(value: number | null, empty: string) {
  return value === null ? empty : value.toLocaleString("en-US");
}

export const pricingFaq = [
  {
    q: "Is there a free trial?",
    a: `Yes. A new company can start a ${SIGNUP_TRIAL_DAYS}-day ${PLANS.business.label} trial with every add-on, and no card is needed. When it ends, pick a plan or drop to ${PLANS.free.label}'s limits. We email the owner before it does.`,
  },
  {
    q: "What happens if we go over our asset limit?",
    a: `Nothing stops working, and Nidus never blocks you from adding or editing assets. On a paid plan paid on the web, each active asset over your plan's allotment is billed per month (${OVERAGE_PRICE_TEXT}), on the highest count in the billing period, with your next invoice. ${PLANS.free.label} is not billed per asset: from ${CAP_WARN_PERCENT}% you see a reminder, you can go up to ${CAP_GRACE_PERCENT}% over for ${CAP_GRACE_DAYS} days, and then we keep asking you to upgrade. Plans bought in the iPhone or iPad app work the same way as ${PLANS.free.label}, because the App Store cannot bill per asset.`,
  },
  {
    q: "How is pay-per-asset billed?",
    a: `Nidus counts active (not archived) assets every hour and keeps the highest count over your allotment during the billing period. That number times your plan's price per extra asset is added to the next invoice; on yearly billing it is added at the yearly renewal at ${YEARLY_MONTHS} months' rate. Nothing extra is billed during a trial. When the extra assets cost more than the next plan up, Administration → Billing says so.`,
  },
  {
    q: "What happens at the user limit?",
    a: `${PLANS.free.label} includes ${PLANS.free.userCap} user and ${PLANS.starter.label} ${PLANS.starter.userCap} users. At the limit, inviting another person asks you to upgrade. Everyone who already has access keeps it. ${PLANS.team.label} and above have unlimited users.`,
  },
  {
    q: "What are add-ons?",
    a: `${listWords(ADDON_KEYS.map((addon) => ADDONS[addon].label))} are priced per company, at ${ADDON_PRICE_TEXT}, on ${listWords(ADDON_PLAN_LABELS)}. ${listWords(ADDON_INCLUDED_LABELS)} include all of them.`,
  },
  {
    q: "Can I have Intune without Entra?",
    a: `No. Intune discovery is part of the ${ADDONS.entra.label} add-on, with single sign-on and directory sync. Datto and Freshdesk are separate add-ons.`,
  },
  {
    q: "Is single sign-on required?",
    a: `No. Every company signs in with email and password by default. Microsoft Entra single sign-on comes with ${entitlementAvailability("sso")}.`,
  },
  {
    q: "Is there a discount for paying yearly?",
    a: `Yes. Yearly billing is ${YEARLY_MONTHS} months for twelve, on plans and add-ons.`,
  },
  {
    q: "Can we change or cancel our plan?",
    a: "Yes, any time from Administration → Billing. A plan change takes effect right away and is prorated on your next invoice. Cancelling keeps your plan until the end of the period you paid for, then moves you to Free's limits. Nothing is deleted when you cancel.",
  },
  {
    q: "Are the prices before tax?",
    a: "Yes. Prices exclude sales tax and VAT. Link, which sells paid plans, calculates and collects tax where it applies.",
  },
];

const PLAN_FEATURES: Record<Exclude<PlanKey, "enterprise">, string[]> = {
  free: ["Assets, stock, locations, and categories", "Phone app for scanning and counts", "DYMO QR labels", "Custody and audit trail"],
  starter: ["Everything in Free", "Reports, budgets, and the month-end report", "Your logo, colors, and tab icon", "Add-ons available"],
  team: ["Everything in Starter", "Unlimited users", "Room for a growing fleet", "Add-ons available"],
  business: ["Everything in Team", "Microsoft Entra SSO and Intune", "Device management and Freshdesk", "Audit export"],
};

/** Entitlements shown row by row in the comparison, in reading order. */
const COMPARE_ENTITLEMENTS: readonly Entitlement[] = ["reports", "branding", "auditExport", "sso", "intune", "datto", "freshdesk"];

function Included() {
  return (
    <>
      <Check aria-hidden className="mx-auto size-4 text-primary" />
      <span className="sr-only">Included</span>
    </>
  );
}

function IncludedCell({ plan, entitlement }: { plan: PlanKey; entitlement: Entitlement }) {
  const details = PLANS[plan];
  if (details.entitlements.includes(entitlement)) return <Included />;
  if (entitlementSource(entitlement).kind === "addon") {
    return details.includesAllAddons ? <Included /> : <span className="text-muted-foreground">Add-on</span>;
  }
  return (
    <span className="text-muted-foreground">
      <span aria-hidden>—</span>
      <span className="sr-only">Not included</span>
    </span>
  );
}

function PlanComparison() {
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card">
      <table className="w-full min-w-[40rem] border-collapse text-sm">
        <caption className="sr-only">What each plan includes</caption>
        <thead>
          <tr className="border-b bg-muted/40 text-left">
            <th scope="col" className="p-4 font-medium">
              Feature
            </th>
            {PLAN_KEYS.map((plan) => (
              <th key={plan} scope="col" className="p-4 text-center font-semibold">
                {PLANS[plan].label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="border-b">
            <th scope="row" className="p-4 text-left font-normal">
              Assets included
            </th>
            {PLAN_KEYS.map((plan) => (
              <td key={plan} className="p-4 text-center">
                {limitLabel(PLANS[plan].assetCap, "Custom")}
              </td>
            ))}
          </tr>
          <tr className="border-b">
            <th scope="row" className="p-4 text-left font-normal">
              Each extra asset
            </th>
            {PLAN_KEYS.map((plan) => (
              <td key={plan} className="p-4 text-center">
                {overageCell(plan)}
              </td>
            ))}
          </tr>
          <tr className="border-b">
            <th scope="row" className="p-4 text-left font-normal">
              Users
            </th>
            {PLAN_KEYS.map((plan) => (
              <td key={plan} className="p-4 text-center">
                {PLANS[plan].userCap === null ? "Unlimited" : PLANS[plan].userCap}
              </td>
            ))}
          </tr>
          {COMPARE_ENTITLEMENTS.map((entitlement) => (
            <tr key={entitlement} className="border-b last:border-0">
              <th scope="row" className="p-4 text-left font-normal">
                {ENTITLEMENT_LABELS[entitlement]}
              </th>
              {PLAN_KEYS.map((plan) => (
                <td key={plan} className="p-4 text-center">
                  <IncludedCell plan={plan} entitlement={entitlement} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AddonTable() {
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">Add-ons, prices, and the plans that include them</caption>
        <thead>
          <tr className="border-b bg-muted/40 text-left">
            <th scope="col" className="p-4 font-medium">
              Add-on
            </th>
            <th scope="col" className="p-4 font-medium">
              Price per company
            </th>
            <th scope="col" className="p-4 font-medium">
              Included on
            </th>
          </tr>
        </thead>
        <tbody>
          {ADDON_KEYS.map((addon) => (
            <tr key={addon} className="border-b last:border-0 align-top">
              <th scope="row" className="p-4 text-left font-normal">
                <span className="block font-medium text-foreground">{ADDONS[addon].label}</span>
                <span className="mt-1 block text-muted-foreground">{ADDONS[addon].description}</span>
              </th>
              <td className="p-4 whitespace-nowrap">{ADDON_PRICE_TEXT}</td>
              <td className="p-4">
                {listWords(ADDON_INCLUDED_LABELS)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Callout({ icon: Icon, title, children }: { icon: IconType; title: string; children: ReactNode }) {
  return (
    <div className="rounded-3xl border bg-card p-6">
      <span className="inline-flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15">
        <Icon aria-hidden className="size-5" />
      </span>
      <h3 className="mt-4 font-semibold tracking-tight">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{children}</p>
    </div>
  );
}

export function PricingPage() {
  const [yearly, setYearly] = useState(false);
  const interval = yearly ? "year" : "month";
  const plans = (["free", "starter", "team", "business"] as const).map((key) => ({ key, ...PLANS[key] }));
  // While signup is closed (or unknown), every button goes to Contact.
  const open = useSignupOpen();
  const enterprise = PLANS.enterprise;
  return (
    <MarketingLayout>
      <PageHero
        path="/pricing"
        eyebrow="Pricing"
        title="Plans that grow with your fleet"
        lead="Start free, then pay for the assets and people you track. Go past your plan's assets and you pay a little per extra asset; Nidus never stops your asset work."
      />

      <Section title="Plans">
        <div className="mb-6 flex flex-wrap items-center gap-3 text-sm" role="group" aria-label="Billing period">
          <Button type="button" size="sm" variant={yearly ? "outline" : "default"} aria-pressed={!yearly} onClick={() => setYearly(false)}>
            Monthly
          </Button>
          <Button type="button" size="sm" variant={yearly ? "default" : "outline"} aria-pressed={yearly} onClick={() => setYearly(true)}>
            Yearly
          </Button>
          <span className="text-muted-foreground">Yearly is {YEARLY_MONTHS} months for twelve.</span>
        </div>
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
          {plans.map((plan) => {
            const featured = plan.key === "business";
            const price = planPriceMinor(plan.key, interval);
            return (
              <div
                key={plan.key}
                className={
                  featured
                    ? "relative flex flex-col rounded-3xl border-2 border-primary/40 bg-card p-7 shadow-lg shadow-primary/5"
                    : "flex flex-col rounded-3xl border bg-card p-7"
                }
              >
                {featured ? (
                  <span className="absolute -top-3 left-7 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground">
                    Every add-on included
                  </span>
                ) : null}
                <h3 className="text-xl font-semibold tracking-tight">{plan.label}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{plan.summary}</p>
                <p className="mt-5 text-3xl font-semibold tracking-tight">
                  {formatPriceMinor(price)}
                  {price ? <span className="text-base font-normal text-muted-foreground">/{yearly ? "yr" : "mo"}</span> : null}
                </p>
                <p className="text-sm text-muted-foreground">
                  {limitLabel(plan.assetCap, "Custom")} assets · {plan.userCap === null ? "unlimited users" : `${plan.userCap} ${plan.userCap === 1 ? "user" : "users"}`}
                </p>
                <p className="text-xs text-muted-foreground">
                  {assetOverageMinor(plan.key, "month") !== null
                    ? `Then ${formatPriceMinor(assetOverageMinor(plan.key, "month"))} per extra asset a month`
                    : "Upgrade for more assets"}
                </p>
                <ul className="mt-6 grid gap-2.5 text-sm">
                  {PLAN_FEATURES[plan.key as Exclude<PlanKey, "enterprise">].map((item) => (
                    <li key={item} className="flex gap-3">
                      <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                      {item}
                    </li>
                  ))}
                </ul>
                <Button asChild variant={featured ? "default" : "outline"} className="mt-8">
                  {open ? (
                    <Link to="/start" search={plan.key === "free" ? { plan: "free" } : { plan: plan.key, interval }}>
                      {plan.key === "free" ? "Start free" : "Get started"} <ArrowRight aria-hidden />
                    </Link>
                  ) : (
                    <Link to="/contact">
                      Contact us <ArrowRight aria-hidden />
                    </Link>
                  )}
                </Button>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex flex-col gap-6 rounded-3xl border bg-card p-7 md:flex-row md:items-center md:justify-between">
          <div>
            <h3 className="text-xl font-semibold tracking-tight">{enterprise.label}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{enterprise.summary}</p>
            <p className="mt-3 text-sm text-muted-foreground">
              More than {limitLabel(PLANS.business.assetCap, "")} assets, several companies, or your own terms.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-6">
            <p className="text-3xl font-semibold tracking-tight">Custom</p>
            <Button asChild variant="outline">
              <Link to="/contact">
                Contact us <ArrowRight aria-hidden />
              </Link>
            </Button>
          </div>
        </div>
      </Section>

      <Section
        muted
        eyebrow="Add-ons"
        title="Add Entra, device management, or Freshdesk"
        lead={`Each add-on is priced per company. ${listWords(ADDON_INCLUDED_LABELS)} include all three.`}
      >
        <div className="flex items-start gap-4">
          <span className="hidden size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15 sm:inline-flex">
            <Fingerprint aria-hidden className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <AddonTable />
          </div>
        </div>
      </Section>

      <Section eyebrow="Compare" title="Every plan, side by side">
        <PlanComparison />
        <p className="mt-4 text-sm text-muted-foreground">
          Add-ons are sold separately on {listWords(ADDON_PLAN_LABELS)}. {listWords(ADDON_INCLUDED_LABELS)} include them.
        </p>
      </Section>

      <Section muted eyebrow="Good to know" title="Trials, limits, and billing">
        <div className="grid gap-5 md:grid-cols-3">
          {open ? (
            <Callout icon={Timer} title={`${SIGNUP_TRIAL_DAYS}-day Business trial`}>
              No card needed. Try every add-on for {SIGNUP_TRIAL_DAYS} days.{" "}
              <Link to="/start" className="font-medium text-primary underline-offset-4 hover:underline">
                Start the trial
              </Link>
              .
            </Callout>
          ) : null}
          <Callout icon={Layers} title="Pay per extra asset">
            Paid plans go past their assets at {OVERAGE_PRICE_TEXT} per extra asset a month, on the period&apos;s highest count. {PLANS.free.label}{" "}
            warns at {CAP_WARN_PERCENT}% and asks you to upgrade. Nidus never blocks asset work.
          </Callout>
          <Callout icon={History} title="Change or cancel any time">
            Plan changes apply right away and are prorated. Cancelling keeps your plan until the period ends, and nothing is deleted.
          </Callout>
        </div>
      </Section>

      <Section muted eyebrow="Questions" title="Pricing FAQ">
        <Faq items={pricingFaq} />
      </Section>

      <CtaBand title="Talk to us about your fleet" />
    </MarketingLayout>
  );
}

/* ---------------------------------- security ----------------------------------- */

export const securityFaq = [
  {
    q: "Can one company see another company's data?",
    a: "No. Every record belongs to one company, and every query loads the company from the signed-in user. A record from another company returns the same not-found error as one that does not exist.",
  },
  {
    q: "How are passwords stored?",
    a: "As salted PBKDF2 hashes, scoped to one company. Passwords must be 12 to 128 characters, and repeated failed sign-ins are slowed down.",
  },
  {
    q: "Do you support two-step verification and passkeys?",
    a: "Yes. Anyone can turn on two-step verification with an authenticator app and ten recovery codes, or add a passkey, from their profile. They can also see their signed-in sessions and end any of them.",
  },
  {
    q: "What if our single sign-on breaks?",
    a: "The company owner can enroll a break-glass recovery sign-in that uses a password plus an authenticator app, and still works when Microsoft sign-in does not.",
  },
];

export function SecurityPage() {
  return (
    <MarketingLayout>
      <PageHero
        path="/security"
        eyebrow="Security"
        title="Isolated by company, denied by default"
        lead="Nidus is multi-tenant from the ground up. Each company's data stays inside that company, access starts at zero, and the changes that matter leave an audit trail."
        aside={<TenantMock />}
      />

      <Section eyebrow="Tenancy" title="Every company is its own space">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <FeatureCard icon={Layers} title="Tenant isolation">
            The company comes from the signed-in user, never from the request. Other companies' records are simply not found.
          </FeatureCard>
          <FeatureCard icon={Building2} title="Your own subdomain">
            Each company signs in at its own address, such as acme.nidus.sh, branded with its own name, logo, and colors.
          </FeatureCard>
          <FeatureCard icon={Users} title="One company per person">
            A person belongs to one company. The same email in two companies is two separate accounts.
          </FeatureCard>
        </div>
      </Section>

      <Section muted eyebrow="Sign-in" title="Email and password by default, Entra when you want it">
        <Split title="Sign-in options" visual={<SignInVisual />}>
          <CheckList
            items={[
              <>
                <strong>Email and password</strong> for every company, with a 12 to 128 character policy
              </>,
              <>
                <strong>Throttled failures:</strong> repeated wrong passwords add a growing wait
              </>,
              <>
                <strong>Two-step verification</strong> with an authenticator app and recovery codes, or a <strong>passkey</strong>
              </>,
              <>
                <strong>Session control:</strong> see every signed-in device and end any of them; a password change ends the rest
              </>,
              <>
                <strong>Email links</strong> for invites and password resets, plus a notice when security settings change
              </>,
              <>
                <strong>Microsoft Entra SSO</strong> as a paid add-on, with roles from security groups
              </>,
              <>
                <strong>Owner recovery</strong> with a password and authenticator app as a break-glass path
              </>,
              <>
                <strong>New owners</strong> get an emailed invite link and choose their own password
              </>,
            ]}
          />
          <Link to="/pricing" className="mt-6 inline-flex items-center gap-1 font-medium text-primary">
            See the SSO add-on <ArrowRight aria-hidden className="size-4" />
          </Link>
        </Split>
      </Section>

      <Section eyebrow="Access" title="Least privilege, out of the box">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <FeatureCard icon={ShieldCheck} title="Deny by default">
            No role means no access. A blocked user sees why, and nothing else.
          </FeatureCard>
          <FeatureCard icon={UserCog} title="Five roles">
            Admin, Manager, Tech, Inventory, and Viewer, each with a fixed permission set.
          </FeatureCard>
          <FeatureCard icon={MapPin} title="Location scopes">
            Limit a person to a site and everything under it. Out-of-scope records are hidden and out-of-scope changes are refused.
          </FeatureCard>
          <FeatureCard icon={LogOut} title="Session revocation">
            A password change or an admin reset ends sessions right away, not when a token expires.
          </FeatureCard>
          <FeatureCard icon={History} title="Audit trail">
            Changes record the actor, the time, and the values before and after.
          </FeatureCard>
          <FeatureCard icon={KeyRound} title="Write-only secrets">
            Integration keys cannot be read back after saving. Admin screens show only the last four characters.
          </FeatureCard>
        </div>
      </Section>

      <Section muted eyebrow="Safeguards" title="People stay in control of the record">
        <div className="grid gap-5 sm:grid-cols-3">
          <FeatureCard icon={Lock} title="Human approval">
            Discovery tools suggest. A person approves new assets and stock adjustments.
          </FeatureCard>
          <FeatureCard icon={Timer} title="Soft archive">
            Assets are archived rather than deleted by default, so history and custody survive.
          </FeatureCard>
          <FeatureCard icon={LifeBuoy} title="Recovery checks">
            Admins can review a recovery posture snapshot for their company.
          </FeatureCard>
        </div>
      </Section>

      <Section eyebrow="Questions" title="Security FAQ">
        <Faq items={securityFaq} />
      </Section>

      <CtaBand title="Have a security questionnaire?" body="Send it over. We will answer it directly and tell you plainly where Nidus stands today." />
    </MarketingLayout>
  );
}

function SignInVisual() {
  return (
    <div aria-hidden className="mx-auto w-full max-w-sm rounded-2xl border bg-card p-6 shadow-lg shadow-primary/5">
      <p className="text-center text-sm font-semibold">Sign in to Acme IT</p>
      <p className="text-center font-mono text-[11px] text-muted-foreground">acme.nidus.sh</p>
      <div className="mt-5 grid gap-3">
        <div className="h-9 rounded-md border bg-background px-3 text-xs leading-9 text-muted-foreground">you@acme.com</div>
        <div className="h-9 rounded-md border bg-background px-3 text-xs leading-9 text-muted-foreground">••••••••••••••</div>
        <div className="h-9 rounded-md bg-primary text-center text-xs leading-9 font-medium text-primary-foreground">Continue</div>
        <p className="text-center text-[11px] text-muted-foreground">Then your password, two-step code, or a passkey</p>
        <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
          <span className="h-px flex-1 bg-border" /> SSO add-on <span className="h-px flex-1 bg-border" />
        </div>
        <div className="h-9 rounded-md border text-center text-xs leading-9 font-medium">Continue with Microsoft</div>
      </div>
    </div>
  );
}

/* ------------------------------------ about ------------------------------------ */

export function AboutPage() {
  return (
    <MarketingLayout>
      <PageHero
        path="/about"
        eyebrow="About"
        title={TAGLINE}
        lead="Nidus is made by people who have run IT: counted stockrooms at quarter end, chased unsigned laptop handoffs, and reconciled three spreadsheets that disagreed. We are building the platform we wanted."
      />

      <Section eyebrow="Why Nidus" title="IT deserves software that respects the record">
        <div className="grid gap-10 text-lg leading-8 text-muted-foreground lg:grid-cols-2">
          <p>
            Asset tools often fall into two camps: heavy suites built for procurement, or lightweight trackers that cannot tell you who has a
            device or why a count is off. Nidus sits in the middle. It is built around the daily work of an IT team, from receiving stock to
            handing a laptop to a new hire.
          </p>
          <p>
            We start with assets and inventory because everything else in IT touches them: tickets, onboarding, security, and budgets. The
            same tenants, roles, and audit trail will carry the next parts of the platform.
          </p>
        </div>
      </Section>

      <Section muted eyebrow="Principles" title="How we build">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <FeatureCard icon={Users} title="People in the loop">
            Automation suggests. Someone with the right role decides.
          </FeatureCard>
          <FeatureCard icon={History} title="Nothing silent">
            Changes that matter leave an audit row with a before and after.
          </FeatureCard>
          <FeatureCard icon={Wrench} title="Field-ready">
            Scanning, counts, and labels work where IT actually works.
          </FeatureCard>
          <FeatureCard icon={Palette} title="Your brand">
            Every company gets its own subdomain and its own look.
          </FeatureCard>
        </div>
      </Section>

      <Section eyebrow="Where we are" title="Early access, growing on purpose">
        <Split title="Asset and inventory management is the first chapter" visual={<TenantMock />}>
          <p>
            Nidus is onboarding early IT teams. We work with each company closely, listen, and ship what those teams need
            next.
          </p>
          <CheckList
            className="mt-6"
            items={[
              <>Web first, and on iPhone and iPad for scanning and counts</>,
              <>Integrations with Intune, Datto, Freshdesk, Entra, and Teams</>,
              <>More IT workflows on the same platform over time</>,
            ]}
          />
        </Split>
      </Section>

      <CtaBand />
    </MarketingLayout>
  );
}

/* ----------------------------------- contact ----------------------------------- */

function mailtoHref(subject: string, body: string) {
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

type ContactState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent" }
  | { kind: "error"; message: string; field?: string };

const fieldIds: Record<string, string> = {
  name: "contact-name",
  email: "contact-email",
  company: "contact-company",
  teamSize: "contact-size",
  message: "contact-message",
};

export function ContactPage() {
  const signupOpen = useSignupOpen();
  const [state, setState] = useState<ContactState>({ kind: "idle" });
  const sending = state.kind === "sending";
  const fieldError = state.kind === "error" ? state.field : undefined;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const field = (name: string) => String(data.get(name) ?? "");
    setState({ kind: "sending" });
    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: field("name"),
          email: field("email"),
          company: field("company"),
          teamSize: field("size"),
          message: field("message"),
          ssoInterest: data.get("sso") === "on",
          website: field("website"),
        }),
      });
      const result = (await response.json().catch(() => null)) as { ok?: boolean; message?: string; field?: string } | null;
      if (response.ok && result?.ok) {
        form.reset();
        setState({ kind: "sent" });
        return;
      }
      const failed: ContactState = {
        kind: "error",
        message: result?.message ?? "We could not send your message.",
        ...(result?.field ? { field: result.field } : {}),
      };
      setState(failed);
      const id = result?.field ? fieldIds[result.field] : undefined;
      if (id) document.getElementById(id)?.focus();
    } catch {
      setState({ kind: "error", message: "We could not reach Nidus. Check your connection and try again." });
    }
  }

  const invalid = (name: string) => (fieldError === name ? { "aria-invalid": true, "aria-describedby": "contact-error" } : {});

  return (
    <MarketingLayout>
      <PageHero
        path="/contact"
        eyebrow={signupOpen ? "Contact" : "Request access"}
        title="Bring Nidus to your IT team"
        lead={
          signupOpen
            ? "Questions, a walkthrough, or Enterprise terms: tell us a little about your environment and we will reply by email. To start right away, create your company at nidus.sh/start."
            : "Company signup is by invitation while we onboard early teams. Tell us a little about your environment and we will reply by email to set up your company subdomain."
        }
      />

      <section className="pb-20">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 pt-12 sm:px-6 lg:grid-cols-[1.2fr_0.8fr] lg:pt-16">
          {state.kind === "sent" ? (
            <div className="grid content-start gap-4 rounded-3xl border bg-card p-6 sm:p-8" role="status" aria-live="polite">
              <span className="inline-flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Check aria-hidden className="size-5" />
              </span>
              <h2 className="text-xl font-semibold tracking-tight">Thanks, we have your message</h2>
              <p className="text-muted-foreground">
                We read every request and will reply by email, usually within one business day.
              </p>
              <div>
                <Button type="button" variant="outline" onClick={() => setState({ kind: "idle" })}>
                  Send another message
                </Button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={onSubmit}
              className="grid gap-5 rounded-3xl border bg-card p-6 sm:p-8"
              aria-describedby="contact-note"
              aria-busy={sending}
            >
              <h2 className="text-xl font-semibold tracking-tight">Request access</h2>
              <div className="grid gap-5 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="contact-name">Your name</Label>
                  <Input id="contact-name" name="name" autoComplete="name" required maxLength={100} disabled={sending} {...invalid("name")} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="contact-email">Work email</Label>
                  <Input
                    id="contact-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                    disabled={sending}
                    {...invalid("email")}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="contact-company">Company</Label>
                  <Input
                    id="contact-company"
                    name="company"
                    autoComplete="organization"
                    required
                    maxLength={120}
                    disabled={sending}
                    {...invalid("company")}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="contact-size">IT team size</Label>
                  <Input
                    id="contact-size"
                    name="size"
                    inputMode="numeric"
                    placeholder="e.g. 6"
                    maxLength={20}
                    disabled={sending}
                    {...invalid("teamSize")}
                  />
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="contact-message">What would you like Nidus to handle?</Label>
                <Textarea
                  id="contact-message"
                  name="message"
                  rows={5}
                  maxLength={4000}
                  disabled={sending}
                  placeholder="Devices you track, number of sites, tools you use today…"
                  {...invalid("message")}
                />
              </div>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" name="sso" disabled={sending} className="mt-0.5 size-4 accent-[var(--primary)]" />
                <span>We are interested in the Microsoft Entra single sign-on add-on</span>
              </label>
              {/* Honeypot: hidden from people and assistive tech; bots tend to fill it. */}
              <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
                <label htmlFor="contact-website">Website</label>
                <input id="contact-website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
              </div>
              {state.kind === "error" ? (
                <div id="contact-error" role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm">
                  <p className="font-medium text-destructive">{state.message}</p>
                  {state.field ? null : (
                    <p className="mt-1 text-muted-foreground">
                      You can also email us at{" "}
                      <a className="font-medium text-foreground underline" href={`mailto:${CONTACT_EMAIL}`}>
                        {CONTACT_EMAIL}
                      </a>
                      .
                    </p>
                  )}
                </div>
              ) : null}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <Button type="submit" size="lg" disabled={sending}>
                  {sending ? (
                    <>
                      <Loader2 aria-hidden className="animate-spin" /> Sending…
                    </>
                  ) : (
                    <>
                      Send request <Send aria-hidden />
                    </>
                  )}
                </Button>
                <p id="contact-note" className="text-sm text-muted-foreground">
                  We only use these details to reply to you.
                </p>
              </div>
              <p className="sr-only" aria-live="polite">
                {sending ? "Sending your message" : ""}
              </p>
            </form>
          )}

          <aside className="grid content-start gap-5">
            <div className="rounded-3xl border bg-card p-6">
              <h2 className="font-semibold">Email us directly</h2>
              <p className="mt-2 text-sm text-muted-foreground">Questions, security reviews, or anything else.</p>
              <a
                href={mailtoHref("Hello from the Nidus site", "")}
                className="mt-4 inline-flex items-center gap-2 font-medium text-primary underline-offset-4 hover:underline"
              >
                <Mail aria-hidden className="size-4" /> {CONTACT_EMAIL}
              </a>
            </div>
            <div className="rounded-3xl border bg-card p-6">
              <h2 className="font-semibold">Already have a company?</h2>
              <p className="mt-2 text-sm text-muted-foreground">Sign in at your company address, or find it by name.</p>
              <Button asChild variant="outline" className="mt-4">
                <Link to="/sign-in">
                  Sign in
                </Link>
              </Button>
            </div>
            <div className="rounded-3xl border bg-muted/40 p-6 text-sm text-muted-foreground">
              <h2 className="font-semibold text-foreground">What happens next</h2>
              <ol className="mt-3 grid list-decimal gap-2 pl-5">
                <li>We reply to learn about your team and devices.</li>
                <li>We create your company and its subdomain.</li>
                <li>Your owner gets an emailed invite link and sets their own password.</li>
              </ol>
            </div>
          </aside>
        </div>
      </section>
    </MarketingLayout>
  );
}
