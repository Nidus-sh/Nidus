import { Link } from "@tanstack/react-router";
import { useSignupCta } from "~/lib/signup-cta";
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Camera,
  ClipboardCheck,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderTree,
  History,
  LayoutDashboard,
  ListChecks,
  MapPin,
  Mail,
  MessageSquare,
  Moon,
  Network,
  PackageCheck,
  PenLine,
  Inbox,
  Keyboard,
  Printer,
  QrCode,
  Radar,
  ScanLine,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Tag,
  TicketCheck,
  Undo2,
  Upload,
  UserCheck,
  WifiOff,
} from "lucide-react";
import { entitlementAvailability, type Entitlement } from "@itam/shared";
import { Button } from "~/components/ui/button";
import { MarketingLayout } from "~/components/marketing/site-header";
import {
  AlertsMock,
  AppWindowMock,
  CountMock,
  CustodyMock,
  DymoLabelMock,
  PhoneScanMock,
  PhotoMock,
  PrintMock,
  ReportMock,
} from "~/components/marketing/mocks";
import { CheckList, CtaBand, Faq, FeatureCard, PageHero, Section, Split } from "~/components/marketing/sections";
import { MARKETING_PAGES } from "~/lib/seo";

/** Says which plan or add-on a gated feature needs, from the shared catalog. */
function PlanNote({ entitlement }: { entitlement: Entitlement }) {
  return <span className="mt-3 block text-sm font-medium text-foreground">Needs {entitlementAvailability(entitlement)}.</span>;
}

const FEATURE_DETAILS = [
  { path: "/features/asset-inventory", icon: Boxes, blurb: "Assets, stock, reorder points, invoices, and CSV import." },
  { path: "/features/mobile-scanning", icon: ScanLine, blurb: "Camera scanning, counts, and direct DYMO QR printing." },
  { path: "/features/custody-audit", icon: UserCheck, blurb: "Assign to anyone in your directory, signed, with an audit trail." },
  { path: "/features/reports-alerts", icon: BarChart3, blurb: "Six report families, an export center, and an alert inbox." },
] as const;

function pageName(path: string) {
  return MARKETING_PAGES.find((page) => page.path === path)?.name ?? path;
}

function RelatedFeatures({ current }: { current: string }) {
  return (
    <Section muted eyebrow="Keep exploring" title="More of what Nidus does">
      <div className="grid gap-5 sm:grid-cols-3">
        {FEATURE_DETAILS.filter((item) => item.path !== current).map((item) => (
          <FeatureCard key={item.path} icon={item.icon} title={pageName(item.path)} to={item.path}>
            {item.blurb}
          </FeatureCard>
        ))}
      </div>
    </Section>
  );
}

function HeroActions({ secondary }: { secondary?: { to: string; label: string } }) {
  const cta = useSignupCta();
  return (
    <div className="mt-8 flex flex-col gap-3 sm:flex-row">
      <Button asChild size="lg">
        <Link to={cta.to}>
          {cta.label} <ArrowRight aria-hidden />
        </Link>
      </Button>
      {secondary ? (
        <Button asChild size="lg" variant="outline">
          <Link to={secondary.to}>{secondary.label}</Link>
        </Button>
      ) : null}
    </div>
  );
}

/* ---------------------------------- /features ---------------------------------- */

export function FeaturesPage() {
  return (
    <MarketingLayout>
      <PageHero
        path="/features"
        eyebrow="Features"
        title="Everything an IT team needs to account for its hardware"
        lead="Nidus starts with the physical side of IT: devices, spare stock, where it all lives, and who is holding it. Each piece is built to work with the others, with roles and an audit trail underneath."
        aside={<AppWindowMock />}
      >
        <HeroActions secondary={{ to: "/security", label: "Security & access" }} />
      </PageHero>

      <Section eyebrow="Core modules" title="Four areas, one record">
        <div className="grid gap-5 sm:grid-cols-2">
          {FEATURE_DETAILS.map((item) => (
            <FeatureCard key={item.path} icon={item.icon} title={pageName(item.path)} to={item.path}>
              {item.blurb}
            </FeatureCard>
          ))}
        </div>
      </Section>

      <Section muted eyebrow="Connected" title="Works with the tools you already run" lead="Integrations are configured per company by an admin. Secrets are write-only after you save them.">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <FeatureCard icon={Radar} title="Microsoft Intune">
            Discover managed devices and suggest a match or a new asset. A person approves before anything enters the catalog. Open any
            linked asset in the Intune admin center.
            <PlanNote entitlement="intune" />
          </FeatureCard>
          <FeatureCard icon={Radar} title="Datto RMM">
            The same discovery queue for Datto devices, a flag when one stops reporting, and Open in Datto RMM and Web Remote on the
            asset page.
            <PlanNote entitlement="datto" />
          </FeatureCard>
          <FeatureCard icon={TicketCheck} title="Freshdesk">
            Start a ticket from an asset, link an existing ticket by number or link, and track five-in-90-day reliability reviews.
            <PlanNote entitlement="freshdesk" />
          </FeatureCard>
          <FeatureCard icon={Network} title="Microsoft Entra">
            Single sign-on and an hourly people sync from your directory, including departments, managers, and departures.
            <PlanNote entitlement="sso" />
          </FeatureCard>
          <FeatureCard icon={MessageSquare} title="Microsoft Teams">
            Send alerts to a channel through an incoming webhook, alongside the in-app inbox and email.
          </FeatureCard>
          <FeatureCard icon={Mail} title="Email">
            Invites, password resets, acknowledgment requests, alerts, and security notices, sent with your company&apos;s logo.
          </FeatureCard>
        </div>
      </Section>

      <Section eyebrow="Platform" title="Built as a platform, not a single tool">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <FeatureCard icon={ShieldCheck} title="Roles, deny by default" to="/security" linkLabel="Security">
            Admin, Manager, Tech, Inventory, and Viewer. No role means no access to company data.
          </FeatureCard>
          <FeatureCard icon={MapPin} title="Location-scoped access" to="/security" linkLabel="Security">
            Limit a person to a site and every location under it. Everything outside their scope stays hidden.
          </FeatureCard>
          <FeatureCard icon={SlidersHorizontal} title="White-label companies" to="/pricing" linkLabel="Plans">
            Each company gets its own subdomain with its own name, logo, colors, and favicon.
          </FeatureCard>
          <FeatureCard icon={Smartphone} title="Installs on your phone">
            The full product runs in the browser and installs to the home screen, with a phone tab bar and a camera Scan page.
          </FeatureCard>
          <FeatureCard icon={Upload} title="Bring your spreadsheet" to="/features/asset-inventory" linkLabel="Asset & inventory">
            Import assets and stock from CSV. A dry run shows every change first, and a file imports fully or not at all.
          </FeatureCard>
          <FeatureCard icon={Inbox} title="An inbox for alerts" to="/features/reports-alerts" linkLabel="Reports & alerts">
            Every alert lands in a personal inbox with unread counts, and can also go to email and Teams.
          </FeatureCard>
        </div>
      </Section>

      <CtaBand />
    </MarketingLayout>
  );
}

/* ------------------------------ asset & inventory ------------------------------ */

const assetFaq = [
  {
    q: "Does Nidus track serialized devices and bulk stock?",
    a: "Yes. Devices are assets with a unique asset tag and optional serial numbers. Consumables and spares are stock items (SKUs) with a balance at each location.",
  },
  {
    q: "Can discovery tools create assets automatically?",
    a: "Not by default. Intune and Datto feed a discovery queue. A person with permission approves a new asset or links the device to an existing one.",
  },
  {
    q: "What happens to an asset we retire?",
    a: "Assets are archived, not deleted, by default. The history, custody, and audit trail stay in place, and reports can include archived assets when you ask for them.",
  },
  {
    q: "Can we bring in our existing spreadsheet?",
    a: "Yes. Download a CSV template for assets or stock, fill it in, and upload it. Nidus runs a dry run that shows every row it would create, update, or reject, and the import only commits when every row is valid. Up to 500 rows per file.",
  },
  {
    q: "How does Nidus decide when stock is low?",
    a: "Each SKU can have its own reorder point. Items without one use your company default. A daily low-stock alert lists items that are out or at their reorder point.",
  },
];

export function AssetInventoryPage() {
  const path = "/features/asset-inventory";
  return (
    <MarketingLayout>
      <PageHero
        path={path}
        eyebrow="Asset & inventory tracking"
        title="One ledger for every device and every spare"
        lead="Track tagged devices and quantity stock across offices, rooms, shelves, and bins. Every move, receipt, and adjustment is recorded, so on-hand numbers mean something. Bring it all in from a spreadsheet and take it back out as CSV."
        aside={<AppWindowMock />}
      >
        <HeroActions secondary={{ to: "/features/mobile-scanning", label: "See scanning" }} />
      </PageHero>

      <Section eyebrow="Assets" title="Devices with an identity">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <FeatureCard icon={Tag} title="Asset tags">
            A unique tag is the business key for every device and the payload on its QR label. Rename a tag and old labels still resolve.
          </FeatureCard>
          <FeatureCard icon={ListChecks} title="Serials and custom fields">
            Store one or more serial numbers per device, and add typed fields per category.
          </FeatureCard>
          <FeatureCard icon={Camera} title="Photos">
            Take or upload photos and choose which one represents the asset.
          </FeatureCard>
          <FeatureCard icon={FolderTree} title="Categories">
            Group devices by category, each with its own fields and validation.
          </FeatureCard>
          <FeatureCard icon={MapPin} title="Nested locations">
            Model offices, rooms, shelves, and bins, each with a scannable location label.
          </FeatureCard>
          <FeatureCard icon={Radar} title="Discovery queue">
            Intune and Datto suggest devices. Someone approves, links, or ignores each one.
          </FeatureCard>
          <FeatureCard icon={ExternalLink} title="Open in Intune or Datto">
            Jump from an asset to its Intune or Datto RMM record, or start a Datto Web Remote session.
          </FeatureCard>
          <FeatureCard icon={FileText} title="Invoices">
            Upload an invoice once and attach it to every asset and stock item it covers.
          </FeatureCard>
          <FeatureCard icon={TicketCheck} title="Support tab">
            Each asset shows its Freshdesk tickets, with buttons to open a new one or link an existing one.
            <PlanNote entitlement="freshdesk" />
          </FeatureCard>
        </div>
      </Section>

      <Section muted eyebrow="Stock" title="Quantities you can trust">
        <Split title="Transfers, receipts, and adjustments in one place" visual={<CountMock />}>
          <p>
            Stock items keep a balance at each location. Receipts, issues, returns, transfers, and adjustments all write to the same movement
            ledger with an audit row, in a single step. A move that would take a balance below zero is rejected.
          </p>
          <CheckList
            className="mt-6"
            items={[
              <>
                <strong>Transfers</strong> ship from one location and are confirmed at the other
              </>,
              <>
                <strong>Physical counts</strong> record variance instead of overwriting on-hand
              </>,
              <>
                <strong>Adjustments</strong> change a balance only after someone approves them
              </>,
              <>
                <strong>Reorder points</strong> per SKU, with a company default and a daily low-stock alert
              </>,
            ]}
          />
        </Split>
      </Section>

      <Section eyebrow="Your data" title="In from a spreadsheet, out as CSV">
        <div className="grid gap-5 sm:grid-cols-3">
          <FeatureCard icon={Upload} title="CSV import">
            Templates for assets and stock, including category custom fields. A dry run shows every create, update, and error before
            anything is written.
          </FeatureCard>
          <FeatureCard icon={ShieldCheck} title="All or nothing">
            A file imports only when every row is valid, so a half-finished import never leaves the catalog in between.
          </FeatureCard>
          <FeatureCard icon={Download} title="Export center">
            Export assets, stock, tickets, locations, and categories as CSV in the background. Files are kept for seven days.
          </FeatureCard>
        </div>
      </Section>

      <Section muted eyebrow="Questions" title="Asset and inventory FAQ">
        <Faq items={assetFaq} />
      </Section>

      <RelatedFeatures current={path} />
      <CtaBand />
    </MarketingLayout>
  );
}

export const assetInventoryFaq = assetFaq;

/* -------------------------------- mobile & labels ------------------------------- */

const scanFaq = [
  {
    q: "Which barcode types can Nidus scan?",
    a: "QR, Code 128, Code 39, EAN-13, EAN-8, UPC-A, UPC-E, Data Matrix, and PDF417.",
  },
  {
    q: "Which DYMO label sizes are supported?",
    a: "Layouts are sized for DYMO LabelWriter 30334, 30336, 30252, 30347, and the 30333 two-up label. With DYMO Connect installed on the computer, Nidus prints straight to the LabelWriter. Otherwise labels print through the browser print dialog.",
  },
  {
    q: "Is there an app to install?",
    a: "Nidus runs in the browser and installs to a phone's home screen from the browser menu, or with Share, Add to Home Screen on iPhone. There is nothing to download from an app store.",
  },
  {
    q: "Can we use a handheld barcode scanner?",
    a: "Yes. USB and Bluetooth scanners that type into the page work in the Scan box, alongside the phone camera.",
  },
];

export function MobileScanningPage() {
  const path = "/features/mobile-scanning";
  return (
    <MarketingLayout>
      <PageHero
        path={path}
        eyebrow="Mobile scanning & labels"
        title="Scan, count, and label from the stockroom floor"
        lead="Install Nidus on a phone and it becomes a scanner for asset, stock, and location labels. Run counts from the stockroom, and print QR labels straight to the DYMO LabelWriter you already have."
        aside={
          <div className="flex justify-center">
            <PhoneScanMock className="w-64" />
          </div>
        }
      >
        <HeroActions secondary={{ to: "/features/custody-audit", label: "See custody" }} />
      </PageHero>

      <Section eyebrow="Scanning" title="A scan looks things up. It never guesses.">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <FeatureCard icon={ScanLine} title="Nine barcode types">
            QR, Code 128, Code 39, EAN, UPC, Data Matrix, and PDF417 from the phone camera.
          </FeatureCard>
          <FeatureCard icon={QrCode} title="Three label kinds">
            Asset tags, stock labels (SKU), and location labels (LOC) each resolve to the right record.
          </FeatureCard>
          <FeatureCard icon={ShieldCheck} title="Unknown stays unknown">
            An unrecognized code is shown as unresolved. It does not create an asset.
          </FeatureCard>
          <FeatureCard icon={Keyboard} title="Handheld scanners">
            USB and Bluetooth scanners type straight into the Scan box. No pairing with Nidus required.
          </FeatureCard>
          <FeatureCard icon={Smartphone} title="Installs like an app">
            Add Nidus to the home screen. A phone tab bar puts a raised Scan button under your thumb.
          </FeatureCard>
          <FeatureCard icon={Camera} title="Photos from the phone">
            Take asset photos with the phone camera and choose which one represents the asset.
          </FeatureCard>
        </div>
      </Section>

      <Section muted eyebrow="Counts" title="Counting that survives a dead zone">
        <Split title="Counts that sync when you are ready" visual={<CountMock />}>
          <p>
            Start a count at a location and enter or scan what you find. The draft stays in the browser until you sync, so a dropped
            connection does not lose your lines, and it syncs in small batches. A resent batch is never counted twice.
          </p>
          <CheckList
            className="mt-6"
            items={[
              <>
                <WifiOff aria-hidden className="mr-1 inline size-4" /> Lines are kept in the browser until you sync
              </>,
              <>Variances become discrepancies for review, discrepancies first</>,
              <>Unknown codes are kept for follow-up, not dropped</>,
            ]}
          />
        </Split>
      </Section>

      <Section eyebrow="Labels" title="DYMO QR labels, printed from Nidus">
        <div className="grid gap-16">
          <Split title="Five LabelWriter sizes" visual={<DymoLabelMock />}>
            <p>
              Print an asset tag, a SKU label, or a location label with a QR code and the item&apos;s name, sized for DYMO LabelWriter
              30334, 30336, 30252, 30347, or the 30333 two-up label. The QR payload is the same code the scanner reads.
            </p>
          </Split>
          <Split reverse title="Straight to the LabelWriter" visual={<PrintMock />}>
            <p>
              With DYMO Connect installed, Nidus finds your LabelWriters and prints with no print dialog. It remembers the printer for
              each label size, and the roll on a Twin Turbo. Without it, labels open in the browser print dialog.
            </p>
            <div className="mt-6 flex items-center gap-2 text-sm">
              <Printer aria-hidden className="size-4 text-primary" /> No separate label software to license or install.
            </div>
          </Split>
        </div>
      </Section>

      <Section muted eyebrow="Questions" title="Scanning and labels FAQ">
        <Faq items={scanFaq} />
      </Section>

      <RelatedFeatures current={path} />
      <CtaBand />
    </MarketingLayout>
  );
}

export const mobileScanningFaq = scanFaq;

/* -------------------------------- custody & audit ------------------------------- */

const custodyFaq = [
  {
    q: "How does someone acknowledge a device?",
    a: "The assignee signs in and accepts the handoff with a typed name or a drawn signature. Nidus stores the signature with a timestamp and the version of the acknowledgment text.",
  },
  {
    q: "Are people reminded about pending acknowledgments?",
    a: "Yes. Reminders go to the assignee at 24 hours and again at 72 hours, through the channels your company has configured.",
  },
  {
    q: "Can we assign a device to someone who never signs in to Nidus?",
    a: "Yes, with directory sync on. Anyone synced from your Entra directory can hold assets and stock without a Nidus login. If they sign in later, their devices move onto their account and an acknowledgment opens for them.",
  },
  {
    q: "What does the audit trail cover?",
    a: "Catalog changes, custody, stock movements, discovery decisions, role mapping, and admin settings. Each event records who did it, when, and the values before and after.",
  },
];

export function CustodyAuditPage() {
  const path = "/features/custody-audit";
  return (
    <MarketingLayout>
      <PageHero
        path={path}
        eyebrow="Custody & audit"
        title="Know who has every device, and prove it"
        lead="Assign hardware to people, collect a signed acknowledgment, confirm returns, and keep an audit trail of every change. When someone asks where a laptop went, the answer is one search away."
        aside={<CustodyMock />}
      >
        <HeroActions secondary={{ to: "/security", label: "Security & access" }} />
      </PageHero>

      <Section eyebrow="Handoffs" title="Assignment, acknowledgment, return">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <FeatureCard icon={UserCheck} title="Assign">
            Assign to a teammate or anyone in your synced directory, from one searchable picker. Intune can suggest the primary user.
          </FeatureCard>
          <FeatureCard icon={PenLine} title="Acknowledge">
            The assignee signs with a typed name or a drawn signature.
          </FeatureCard>
          <FeatureCard icon={Undo2} title="Return">
            Return a device to stock at a location and close the assignment.
          </FeatureCard>
          <FeatureCard icon={PackageCheck} title="Reconcile">
            Discrepancies from counts and transfers are recorded for review.
          </FeatureCard>
        </div>
      </Section>

      <Section muted eyebrow="Evidence" title="A record you can hand to an auditor">
        <Split title="Every change has an actor and a before-and-after" visual={<PhotoMock />}>
          <p>
            Nidus writes the change and its audit event together, so the record and the history cannot drift apart. Archived assets keep
            their custody and history. Photos attach to assets and to count lines for condition evidence.
          </p>
          <CheckList
            className="mt-6"
            items={[
              <>
                <History aria-hidden className="mr-1 inline size-4" /> Audit trail for catalog, custody, stock, and admin changes
              </>,
              <>Pending acknowledgments get automatic reminders</>,
              <>Custody and acknowledgment report with Excel and PDF export</>,
            ]}
          />
        </Split>
      </Section>

      <Section eyebrow="Questions" title="Custody and audit FAQ">
        <Faq items={custodyFaq} />
      </Section>

      <RelatedFeatures current={path} />
      <CtaBand />
    </MarketingLayout>
  );
}

export const custodyAuditFaq = custodyFaq;

/* -------------------------------- reports & alerts ------------------------------ */

const reportsFaq = [
  {
    q: "Which reports are included?",
    a: "Asset inventory, custody and acknowledgments, stock balances, discovery queue, reliability reviews, and a financial forecast. Each can be filtered, saved, and exported.",
  },
  {
    q: "Where do alerts go?",
    a: "Every alert lands in each person's Nidus inbox, with an unread count in the sidebar. Depending on your setup it can also go to email and a Microsoft Teams channel.",
  },
  {
    q: "Can we export raw data, not just reports?",
    a: "Yes. The export center builds CSV files of assets, stock, tickets, locations, and categories in the background, with the same permissions as the list pages. Each file is kept for seven days.",
  },
  {
    q: "Can alerts wait until morning?",
    a: "Informational email and Teams alerts wait out quiet hours and roll into a daily digest. Urgent alerts still send.",
  },
];

export function ReportsAlertsPage() {
  const path = "/features/reports-alerts";
  return (
    <MarketingLayout>
      <PageHero
        path={path}
        eyebrow="Reports & alerts"
        title="Answers for leadership, alerts for the team"
        lead="Run six report families, export them to Excel or PDF, and give each person a dashboard that shows only what their role allows. Seven alert rules flag what needs attention, and every alert lands in an inbox."
        aside={<ReportMock />}
      >
        <HeroActions secondary={{ to: "/features/asset-inventory", label: "See inventory" }} />
      </PageHero>

      <Section eyebrow="Reports" title="Six report families">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <FeatureCard icon={Boxes} title="Asset inventory">
            Every device by category, status, location, and assignee.
          </FeatureCard>
          <FeatureCard icon={UserCheck} title="Custody & acknowledgments">
            Who holds what, and which handoffs are still unsigned.
          </FeatureCard>
          <FeatureCard icon={ClipboardCheck} title="Stock balances">
            On-hand quantities for every SKU at every location.
          </FeatureCard>
          <FeatureCard icon={Radar} title="Discovery queue">
            Devices waiting for a decision from Intune or Datto.
          </FeatureCard>
          <FeatureCard icon={TicketCheck} title="Reliability reviews">
            Assets with repeat Freshdesk tickets and the decision taken.
          </FeatureCard>
          <FeatureCard icon={BarChart3} title="Financial forecast">
            Purchase cost, straight-line book value, and a 12-month view.
          </FeatureCard>
        </div>
        <div className="mt-8 flex flex-wrap gap-x-8 gap-y-3 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-2">
            <FileSpreadsheet aria-hidden className="size-4 text-primary" /> Excel and PDF export
          </span>
          <span className="inline-flex items-center gap-2">
            <SlidersHorizontal aria-hidden className="size-4 text-primary" /> Saved filters per person
          </span>
          <span className="inline-flex items-center gap-2">
            <LayoutDashboard aria-hidden className="size-4 text-primary" /> Permission-aware dashboards
          </span>
          <span className="inline-flex items-center gap-2">
            <Download aria-hidden className="size-4 text-primary" /> CSV export center
          </span>
        </div>
      </Section>

      <Section muted eyebrow="Alerts" title="Seven rules that watch the fleet for you">
        <Split title="The right alert, to the right people" visual={<AlertsMock />}>
          <CheckList
            items={[
              <>
                <strong>Warranty expiring</strong> within the next 30 days
              </>,
              <>
                <strong>Reliability reviews</strong> when an asset hits five tickets in 90 days
              </>,
              <>
                <strong>Acknowledgment reminders</strong> for unsigned handoffs
              </>,
              <>
                <strong>Discovery backlog</strong> and devices that stop reporting
              </>,
              <>
                <strong>Failed syncs</strong> from Intune, Datto, or Freshdesk
              </>,
              <>
                <strong>Low stock</strong> when SKUs are out or at their reorder point
              </>,
            ]}
          />
          <p className="mt-6 flex items-center gap-2 text-sm">
            <Inbox aria-hidden className="size-4 shrink-0 text-primary" /> An inbox for every person, with unread counts and dismiss.
          </p>
          <p className="mt-2 flex items-center gap-2 text-sm">
            <Moon aria-hidden className="size-4 shrink-0 text-primary" /> Quiet hours and a daily digest for informational alerts.
          </p>
        </Split>
      </Section>

      <Section eyebrow="Questions" title="Reports and alerts FAQ">
        <Faq items={reportsFaq} />
      </Section>

      <RelatedFeatures current={path} />
      <CtaBand />
    </MarketingLayout>
  );
}

export const reportsAlertsFaq = reportsFaq;
