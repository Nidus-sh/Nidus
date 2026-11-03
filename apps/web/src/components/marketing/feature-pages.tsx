import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowRightLeft,
  BarChart3,
  Bell,
  Boxes,
  Camera,
  ClipboardCheck,
  FileSpreadsheet,
  FolderTree,
  History,
  LayoutDashboard,
  ListChecks,
  MapPin,
  MessageSquare,
  Moon,
  PackageCheck,
  PenLine,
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
  UserCheck,
  WifiOff,
} from "lucide-react";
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

const FEATURE_DETAILS = [
  { path: "/features/asset-inventory", icon: Boxes, blurb: "Assets, stock, locations, and categories in one ledger." },
  { path: "/features/mobile-scanning", icon: ScanLine, blurb: "Camera scanning, offline counts, and Dymo QR labels." },
  { path: "/features/custody-audit", icon: UserCheck, blurb: "Assignments, signed acknowledgments, returns, and audit." },
  { path: "/features/reports-alerts", icon: BarChart3, blurb: "Six report families, exports, dashboards, and alerts." },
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
  return (
    <div className="mt-8 flex flex-col gap-3 sm:flex-row">
      <Button asChild size="lg">
        <Link to="/contact">
          Request access <ArrowRight aria-hidden />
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
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <FeatureCard icon={Radar} title="Microsoft Intune">
            Discover managed devices and suggest a match or a new asset. A person approves before anything enters the catalog.
          </FeatureCard>
          <FeatureCard icon={Radar} title="Datto RMM">
            The same discovery queue for Datto devices, with a flag when a device stops reporting.
          </FeatureCard>
          <FeatureCard icon={TicketCheck} title="Freshdesk">
            Link new tickets to assets by tag. Five qualifying tickets in 90 days opens a reliability review.
          </FeatureCard>
          <FeatureCard icon={MessageSquare} title="Microsoft Teams">
            Send alerts to a channel through an incoming webhook, alongside in-app, email, and push.
          </FeatureCard>
        </div>
      </Section>

      <Section eyebrow="Platform" title="Built as a platform, not a single tool">
        <div className="grid gap-5 sm:grid-cols-3">
          <FeatureCard icon={ShieldCheck} title="Roles, deny by default" to="/security" linkLabel="Security">
            Admin, Manager, Tech, Inventory, and Viewer. No role means no access to company data.
          </FeatureCard>
          <FeatureCard icon={SlidersHorizontal} title="White-label companies" to="/pricing" linkLabel="Plans">
            Each company gets its own subdomain with its own name, logo, and colors.
          </FeatureCard>
          <FeatureCard icon={Smartphone} title="Web first, plus a field app">
            The full product runs in the browser. A mobile field app covers scanning, counts, moves, photos, and alerts.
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
    a: "Assets are archived, not deleted. The history, custody, and audit trail stay in place, and reports can include archived assets when you ask for them.",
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
        lead="Track tagged devices and quantity stock across offices, rooms, shelves, and bins. Every move, receipt, and adjustment is recorded, so on-hand numbers mean something."
        aside={<AppWindowMock />}
      >
        <HeroActions secondary={{ to: "/features/mobile-scanning", label: "See scanning" }} />
      </PageHero>

      <Section eyebrow="Assets" title="Devices with an identity">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <FeatureCard icon={Tag} title="Asset tags">
            A unique tag is the business key for every device and the payload on its QR label.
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
            ]}
          />
        </Split>
      </Section>

      <Section eyebrow="Questions" title="Asset and inventory FAQ">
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
    q: "Which Dymo label sizes are supported?",
    a: "Layouts are sized for Dymo LabelWriter 30334, 30336, 30252, and 30347 labels. The web app prints through the browser print dialog. The field app prints or shares a PDF.",
  },
  {
    q: "Do counts work without a connection?",
    a: "Yes. A count is saved on the device and syncs in batches when a connection returns, and it can resume after the app is closed.",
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
        lead="The Nidus field app turns a phone into a scanner for asset, stock, and location labels. Counts keep going when the Wi-Fi does not, and QR labels print on Dymo stock you already have."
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
          <FeatureCard icon={ArrowRightLeft} title="Scan-to-move">
            Move stock or confirm a device location by scanning the item and the destination.
          </FeatureCard>
          <FeatureCard icon={Camera} title="Photos in the field">
            Add asset photos and photos on count lines straight from the camera.
          </FeatureCard>
          <FeatureCard icon={Bell} title="Push alerts">
            Alerts and new assignments arrive as push notifications on the field app.
          </FeatureCard>
        </div>
      </Section>

      <Section muted eyebrow="Counts" title="Counting that survives a dead zone">
        <Split title="Offline counts with resumable sync" visual={<CountMock />}>
          <p>
            Start a count at a location, scan or enter what you find, and keep going without a connection. The draft is stored on the device
            and syncs in small batches when you are back online. A resent batch is never counted twice.
          </p>
          <CheckList
            className="mt-6"
            items={[
              <>
                <WifiOff aria-hidden className="mr-1 inline size-4" /> Works offline on the phone and in the browser
              </>,
              <>Variances become discrepancies for review, discrepancies first</>,
              <>Unknown codes are kept for follow-up, not dropped</>,
            ]}
          />
        </Split>
      </Section>

      <Section eyebrow="Labels" title="Dymo QR labels, printed from Nidus">
        <div className="grid gap-16">
          <Split title="Common LabelWriter sizes" visual={<DymoLabelMock />}>
            <p>
              Print an asset tag, a SKU label, or a location label with a QR code sized for Dymo LabelWriter 30334, 30336, 30252, or 30347
              labels. The QR payload is the same code the scanner reads.
            </p>
          </Split>
          <Split reverse title="Print from the browser or the phone" visual={<PrintMock />}>
            <p>
              On the web, labels open in the browser print dialog. In the field app, print through the system dialog or share a PDF to Dymo
              Connect.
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
            Assign a device to a person. Intune can suggest the primary user; IT confirms it.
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
    a: "Every alert appears in the app. Depending on your setup it can also go to email, a Microsoft Teams channel, and push notifications on the field app.",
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
        lead="Run six report families, export them to Excel or PDF, and give each person a dashboard that shows only what their role allows. Alert rules flag what needs attention before it becomes a ticket."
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
        </div>
      </Section>

      <Section muted eyebrow="Alerts" title="Six rules that watch the fleet for you">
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
            ]}
          />
          <p className="mt-6 inline-flex items-center gap-2 text-sm">
            <Moon aria-hidden className="size-4 text-primary" /> Quiet hours and a daily digest for informational alerts.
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
