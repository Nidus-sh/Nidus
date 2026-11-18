import { Link } from "@tanstack/react-router";
import { api } from "@itam/convex/api";
import { useQuery } from "convex/react";
import { useSignupCta } from "~/lib/signup-cta";
import {
  ArrowRight,
  Bell,
  BarChart3,
  Boxes,
  Camera,
  ClipboardCheck,
  Download,
  FileText,
  Monitor,
  Fingerprint,
  History,
  KeyRound,
  Laptop,
  Layers,
  MapPin,
  MessageSquare,
  Network,
  PackageMinus,
  Palette,
  Play,
  QrCode,
  Radar,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Tag,
  TicketCheck,
  Upload,
  UserCheck,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { formatPriceMinor, PLANS, SIGNUP_TRIAL_DAYS } from "@itam/shared";
import { Button } from "~/components/ui/button";
import { MarketingLayout } from "~/components/marketing/site-header";
import { AppWindowMock, CustodyMock, DymoLabelMock, PhoneScanMock, TenantMock } from "~/components/marketing/mocks";
import { CheckList, CtaBand, Eyebrow, Section, Split, TaglinePill, type IconType } from "~/components/marketing/sections";
import { AppStoreBadge, AppStoreCredit } from "~/components/app-store-badge";
import { cn } from "~/lib/utils";

const today = [
  { icon: Tag, label: "Asset tracking" },
  { icon: Boxes, label: "Inventory & stock" },
  { icon: PackageMinus, label: "Reorder points" },
  { icon: MapPin, label: "Locations" },
  { icon: UserCheck, label: "Custody & acknowledgments" },
  { icon: ScanLine, label: "QR & barcode scanning" },
  { icon: QrCode, label: "DYMO QR labels" },
  { icon: Camera, label: "Photos" },
  { icon: FileText, label: "Invoices" },
  { icon: ClipboardCheck, label: "Physical counts" },
  { icon: Upload, label: "CSV import" },
  { icon: Download, label: "Export center" },
  { icon: Bell, label: "Alert inbox" },
  { icon: BarChart3, label: "Reports" },
  { icon: Radar, label: "Intune & Datto discovery" },
  { icon: TicketCheck, label: "Freshdesk tickets" },
  { icon: Network, label: "Entra directory sync" },
  { icon: History, label: "Audit trail" },
  { icon: Users, label: "Roles & location scopes" },
  { icon: KeyRound, label: "Two-step & passkeys" },
  { icon: Smartphone, label: "iPhone and iPad app" },
];

const principles = [
  {
    title: "A person approves the official record",
    body: "Intune and Datto discovery, a scan, or a count of an unknown code can suggest a match. The catalog changes when someone with permission confirms it.",
  },
  {
    title: "Nothing changes stock without a trace",
    body: "Moves, transfers, and adjustments go through one ledger with an audit row. A count records variance; on-hand changes only after an approved adjustment.",
  },
  {
    title: "A starting point, not the finish line",
    body: "Asset and inventory management is the first part of Nidus. More tools for running IT are coming, built on the same tenants, roles, and audit trail.",
  },
];

export function MarketingHome() {
  const cta = useSignupCta();
  return (
    <MarketingLayout>
      <section className="relative">
        <div className="mx-auto max-w-6xl px-4 pt-14 text-center sm:px-6 lg:pt-24">
          <TaglinePill />
          <h1 className="mx-auto mt-6 max-w-4xl text-4xl font-semibold tracking-tight text-balance sm:text-6xl sm:leading-[1.04]">
            Know every device, every box of stock, and who has it.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-balance text-muted-foreground">
            Scan it, label it, assign it, count it. Nidus pulls devices from Intune and Datto, people from Entra, and tickets from
            Freshdesk, so your inventory stays right without the spreadsheet.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link to={cta.to}>
                {cta.label} <ArrowRight aria-hidden />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="bg-background/60">
              <Link to="/demo">
                <Play aria-hidden /> Try the live demo
              </Link>
            </Button>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            {cta.open ? `${cta.hint}.` : "Company signup is by invitation right now."}{" "}
            <Link to="/sign-in" className="font-medium text-foreground underline-offset-4 hover:underline">
              Already have a company? Sign in
            </Link>
          </p>
        </div>
        <div className="mx-auto mt-14 max-w-6xl px-3 pb-16 sm:px-4 lg:mt-16 lg:pb-24">
          <div className="mk-stage rounded-3xl border p-2 sm:p-4 lg:p-6">
            <AppWindowMock />
          </div>
        </div>
      </section>

      <section aria-labelledby="today-heading">
        <div className="mx-auto max-w-6xl px-4 pb-6 sm:px-6">
          <h2 id="today-heading" className="text-center text-sm font-medium text-muted-foreground">
            In Nidus today
          </h2>
          <ul className="mt-6 flex flex-wrap justify-center gap-2">
            {today.map((item) => (
              <li key={item.label} className="flex items-center gap-2 rounded-full border bg-card px-3.5 py-1.5 text-sm">
                <item.icon aria-hidden className="size-4 shrink-0 text-primary" />
                {item.label}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <Section
        eyebrow="The platform"
        title="One place for the physical side of IT"
        lead="The workflows IT teams already run on spreadsheets and sticky notes, with a person in the loop on every change that matters."
      >
        <div className="grid gap-4 lg:grid-cols-5">
          <BentoCard
            className="lg:col-span-3"
            icon={Boxes}
            title="Asset & inventory tracking"
            to="/features/asset-inventory"
            visual={<LedgerVisual />}
          >
            Tagged devices and quantity stock across sites, rooms, and warehouses. Transfers, receipts, and approved adjustments run
            through one ledger, with a reorder point on every SKU.
          </BentoCard>
          <BentoCard
            className="lg:col-span-2"
            icon={ScanLine}
            title="Mobile scanning & labels"
            to="/features/mobile-scanning"
            visual={<ScanVisual />}
          >
            Scan QR and barcode labels with a phone camera, run counts, and print DYMO QR labels straight from the browser.
          </BentoCard>
          <BentoCard
            className="lg:col-span-2"
            icon={UserCheck}
            title="Custody & audit"
            to="/features/custody-audit"
            visual={<AuditVisual />}
          >
            Assign devices to anyone in your directory, collect a signed acknowledgment, confirm returns, and keep an audit trail of
            every change.
          </BentoCard>
          <BentoCard
            className="lg:col-span-3"
            icon={BarChart3}
            title="Reports & alerts"
            to="/features/reports-alerts"
            visual={<ReportVisual />}
          >
            Six report families with Excel and PDF export, a CSV export center, dashboards that respect permissions, and an alert
            inbox.
          </BentoCard>
        </div>
      </Section>

      <Section muted eyebrow="In the field" title="Built for the stockroom floor, not just the desk">
        <div className="grid gap-20">
          <Split
            eyebrow="Scan"
            title="Point a phone at a label and get the answer"
            visual={
              <div className="flex justify-center">
                <PhoneScanMock className="w-64" />
              </div>
            }
          >
            <p>
              The Nidus iPhone app reads asset tags, stock (SKU) labels, and location labels with
              the camera. A scan looks a code up. It never creates an asset on its own, so a stray barcode cannot pollute the catalog.
            </p>
            <CheckList
              className="mt-6"
              items={[
                <>QR, Code 128, Code 39, EAN, UPC, Data Matrix, and PDF417</>,
                <>USB and Bluetooth scanners work too, typing straight into the box</>,
                <>A tab bar with a raised Scan button, built for one hand</>,
              ]}
            />
            <Link to="/features/mobile-scanning" className="mt-6 inline-flex items-center gap-1 font-medium text-primary">
              See mobile scanning <ArrowRight aria-hidden className="size-4" />
            </Link>
          </Split>
          <Split reverse eyebrow="Label" title="DYMO QR labels without another app to manage" visual={<DymoLabelMock />}>
            <p>
              Print a QR label for an asset, a SKU, or a location straight from Nidus, sized for five common DYMO LabelWriter stocks.
              With DYMO Connect installed, Nidus prints straight to the LabelWriter and remembers the printer for each label size, with
              no print dialog. The browser print dialog is always there as a fallback.
            </p>
          </Split>
        </div>
      </Section>

      <Section eyebrow="Custody" title="Every handoff has a name and a signature">
        <Split title="Assignment is not the end of the story" visual={<CustodyMock />}>
          <p>
            When IT assigns a device, Nidus opens an acknowledgment for that person. The handoff is complete when they sign with a typed
            name or a drawn signature. Returns, transfers, and location changes are recorded with who did them and when.
          </p>
          <CheckList
            className="mt-6"
            items={[
              <>
                <strong>Pending acknowledgments</strong> show up in the app and get reminders
              </>,
              <>
                <strong>Discrepancies</strong> are recorded instead of silently changing a balance
              </>,
              <>
                <strong>Directory people</strong> can hold devices before they ever sign in to Nidus
              </>,
              <>
                <strong>Audit trail</strong> for catalog, custody, stock, and admin changes
              </>,
            ]}
          />
        </Split>
      </Section>

      <Section
        muted
        eyebrow="Connected"
        title="Works with the tools you already run"
        lead="Integrations are set up per company by an admin. Secrets are write-only after you save them."
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <IntegrationCard icon={Radar} title="Microsoft Intune">
            Managed devices land in a discovery queue for a person to approve. Open any linked asset in the Intune admin center.
          </IntegrationCard>
          <IntegrationCard icon={Radar} title="Datto RMM">
            The same discovery queue for Datto devices, plus Open in Datto RMM and Web Remote buttons on the asset page.
          </IntegrationCard>
          <IntegrationCard icon={TicketCheck} title="Freshdesk">
            Start a ticket from an asset, link an existing one by number or link, and see its live status on the asset.
          </IntegrationCard>
          <IntegrationCard icon={Network} title="Microsoft Entra">
            Single sign-on and an hourly people sync from your directory, with departments, managers, and departures.
          </IntegrationCard>
          <IntegrationCard icon={MessageSquare} title="Microsoft Teams">
            Send urgent alerts to a channel through an incoming webhook, alongside the inbox and email.
          </IntegrationCard>
          <IntegrationCard icon={Upload} title="Your spreadsheets">
            Import assets and stock from CSV with a dry run first, and export any list as CSV from the export center.
          </IntegrationCard>
        </div>
        <Link to="/features" className="mt-8 inline-flex items-center gap-1 font-medium text-primary">
          See every feature <ArrowRight aria-hidden className="size-4" />
        </Link>
      </Section>

      <Section eyebrow="White label" title="Your company, your subdomain, your brand">
        <Split title="Multi-tenant from the first line of code" visual={<TenantMock />}>
          <p>
            Each company gets its own address, such as <span className="font-mono text-sm text-foreground">acme.nidus.sh</span>, with
            its own name, logo, and colors. Catalogs, stock, people, and settings stay inside that company. A record from another company
            is simply not found.
          </p>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <MiniPoint icon={Palette} title="White-label branding">
              Your logo and colors across the company app.
            </MiniPoint>
            <MiniPoint icon={Fingerprint} title="Email & password by default">
              Two-step and passkeys built in. Entra SSO is a paid add-on.
            </MiniPoint>
            <MiniPoint icon={ShieldCheck} title="Deny by default">
              No role means no access. Admins assign five roles.
            </MiniPoint>
            <MiniPoint icon={MapPin} title="Location scopes">
              Limit a person to a site and everything under it.
            </MiniPoint>
            <MiniPoint icon={Layers} title="Isolated tenants">
              Queries load the company from the signed-in user.
            </MiniPoint>
          </div>
        </Split>
      </Section>

      <Section
        muted
        eyebrow="Built by IT, for IT"
        title="Rules that come from running IT"
        lead="Nidus is designed by people who have reconciled the stockroom at quarter end. The defaults favour a clean, trustworthy record over automation that guesses."
      >
        <ol className="grid gap-4 md:grid-cols-3">
          {principles.map((item, index) => (
            <li key={item.title} className="flex flex-col rounded-xl border bg-card p-6">
              <span className="font-mono text-sm font-semibold text-primary">0{index + 1}</span>
              <h3 className="mt-4 font-semibold">{item.title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{item.body}</p>
            </li>
          ))}
        </ol>
        <Button asChild variant="outline" className="mt-8">
          <Link to="/about">
            Why we built Nidus <ArrowRight aria-hidden />
          </Link>
        </Button>
      </Section>

      <AppsSection />

      <Section
        muted
        eyebrow="Pricing"
        title="Start free, then pay for what you track"
        lead={`Free for up to ${PLANS.free.assetCap} assets. Paid plans start at ${formatPriceMinor(PLANS.starter.monthlyMinor)} a month. New companies can start a ${SIGNUP_TRIAL_DAYS}-day Business trial with no card.`}
      >
        <Button asChild variant="outline">
          <Link to="/pricing">
            See plans and add-ons <ArrowRight aria-hidden />
          </Link>
        </Button>
      </Section>

      <CtaBand />
    </MarketingLayout>
  );
}

/**
 * Names the apps. The App Store badge appears only once the operator has set the
 * link; Mac downloads live in the signed-in dashboard, not here.
 */
function AppsSection() {
  const links = useQuery(api.appDownloads.publicLinks, {});
  const appStoreUrl = links?.appStoreUrl ?? null;
  const showWindows = links?.windowsEnabled === true;
  return (
    <Section
      id="apps"
      eyebrow="Apps"
      title="Scan on your phone, manage from your desk"
      lead="Nidus runs on iPhone and iPad for the stockroom floor, and as a Mac app for the desk. Your company signs in the same way on each."
    >
      <div className="grid gap-4 md:grid-cols-3">
        <AppTile icon={Smartphone} title="iPhone and iPad" text="Scan tags, assign gear, take photos, and log trips and time, even without a signal.">
          {appStoreUrl ? (
            <>
              <AppStoreBadge href={appStoreUrl} className="-ml-2.5" />
              <AppStoreCredit />
            </>
          ) : null}
        </AppTile>
        <AppTile icon={Laptop} title="Mac" text="The full dashboard in its own window, with a sidebar that keeps the list and the record side by side." />
        {showWindows ? (
          <AppTile icon={Monitor} title="Windows" text="The same dashboard for Windows PCs, with your company's branding." />
        ) : null}
      </div>
    </Section>
  );
}

function AppTile({ icon: Icon, title, text, children }: { icon: IconType; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card p-6">
      <Icon className="size-6 text-primary" aria-hidden />
      <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
      <p className="text-sm leading-6 text-muted-foreground">{text}</p>
      {children ? <div className="mt-auto flex flex-col gap-2 pt-2">{children}</div> : null}
    </div>
  );
}

/** A feature tile with a small product visual on top, linking to the feature page. */
function BentoCard({
  icon: Icon,
  title,
  to,
  visual,
  className,
  children,
}: {
  icon: IconType;
  title: string;
  to: string;
  visual: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-xl border bg-card transition-colors hover:border-primary/40",
        className,
      )}
    >
      <div aria-hidden className="mk-stage flex h-44 items-center justify-center border-b px-6">
        {visual}
      </div>
      <div className="flex flex-1 flex-col p-6">
        <div className="flex items-center gap-2.5">
          <Icon aria-hidden className="size-4 text-primary" />
          <h3 className="font-semibold tracking-tight">{title}</h3>
        </div>
        <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{children}</p>
        <Link
          to={to}
          className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none"
        >
          Learn more<span className="sr-only"> about {title}</span>
          <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>
    </div>
  );
}

function LedgerVisual() {
  const lines = [
    ["Receipt", "SKU:CBL-USBC", "+40", "HQ · IT room"],
    ["Transfer", "SKU:KBD-STD", "−6", "HQ → Austin"],
    ["Adjustment", "SKU:MSE-WL", "−2", "Approved"],
  ];
  return (
    <div className="w-full max-w-md overflow-hidden rounded-lg border bg-background text-[11px] shadow-sm">
      {lines.map(([kind, sku, qty, where], index) => (
        <div key={sku} className={cn("grid grid-cols-[5.5rem_1fr_2.5rem] items-center gap-2 px-3 py-2", index ? "border-t" : "")}>
          <span className="text-muted-foreground">{kind}</span>
          <span className="min-w-0 truncate">
            <span className="font-mono">{sku}</span>
            <span className="text-muted-foreground"> · {where}</span>
          </span>
          <span className={cn("text-right font-mono font-medium", qty.startsWith("+") ? "text-primary" : "")}>{qty}</span>
        </div>
      ))}
    </div>
  );
}

function ScanVisual() {
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-background px-3 py-2.5 shadow-sm">
      <span className="inline-flex size-10 items-center justify-center rounded-md bg-primary/10 text-primary">
        <ScanLine className="size-5" />
      </span>
      <span className="grid text-[11px] leading-tight">
        <span className="font-mono font-medium">LAP-1042</span>
        <span className="text-muted-foreground">Field laptop · Assigned</span>
      </span>
      <span className="ml-2 rounded-md border px-2 py-1 text-[10px] text-muted-foreground">Print label</span>
    </div>
  );
}

function AuditVisual() {
  return (
    <div className="grid w-full max-w-xs gap-1.5 font-mono text-[10px] text-muted-foreground">
      {["custody.assigned · by J. Rivera", "custody.acknowledgment_signed", "location.confirmed · HQ"].map((line, index) => (
        <span key={line} className="flex items-center gap-2 rounded-md border bg-background px-2.5 py-1.5 shadow-sm">
          <span className={cn("size-1.5 rounded-full", index === 1 ? "bg-primary" : "bg-muted-foreground/50")} />
          {line}
        </span>
      ))}
    </div>
  );
}

function ReportVisual() {
  const bars = [44, 62, 38, 80, 58, 72, 90, 66];
  return (
    <div className="flex w-full max-w-md items-end gap-4">
      <div className="grid shrink-0 gap-1.5">
        {[
          ["Pending acks", "7"],
          ["Warranty < 30d", "19"],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border bg-background px-3 py-1.5 shadow-sm">
            <p className="text-[10px] text-muted-foreground">{label}</p>
            <p className="text-sm font-semibold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <div className="flex h-24 flex-1 items-end gap-1.5">
        {bars.map((height, index) => (
          <span key={index} className="flex-1 rounded-t-sm bg-primary/70" style={{ height: `${height}%` }} />
        ))}
      </div>
    </div>
  );
}

function IntegrationCard({ icon: Icon, title, children }: { icon: IconType; title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary ring-1 ring-primary/15">
          <Icon aria-hidden className="size-4" />
        </span>
        <h3 className="font-semibold tracking-tight">{title}</h3>
      </div>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">{children}</p>
    </div>
  );
}

function MiniPoint({ icon: Icon, title, children }: { icon: IconType; title: string; children: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <Icon aria-hidden className="size-4 text-primary" />
      <h4 className="mt-2 text-sm font-semibold text-foreground">{title}</h4>
      <p className="mt-1 text-sm leading-6">{children}</p>
    </div>
  );
}
