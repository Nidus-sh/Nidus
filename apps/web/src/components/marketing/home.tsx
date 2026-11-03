import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Bell,
  BarChart3,
  Boxes,
  Camera,
  ClipboardCheck,
  Fingerprint,
  History,
  Layers,
  MapPin,
  Palette,
  QrCode,
  ScanLine,
  ShieldCheck,
  Tag,
  UserCheck,
  Users,
} from "lucide-react";
import { Button } from "~/components/ui/button";
import { MarketingLayout } from "~/components/marketing/site-header";
import {
  AppWindowMock,
  CustodyMock,
  DymoLabelMock,
  PhoneScanMock,
  TenantMock,
} from "~/components/marketing/mocks";
import { CheckList, CtaBand, Eyebrow, FeatureCard, Section, Split, TaglinePill } from "~/components/marketing/sections";

const today = [
  { icon: Tag, label: "Asset tracking" },
  { icon: Boxes, label: "Inventory & stock" },
  { icon: MapPin, label: "Locations" },
  { icon: UserCheck, label: "Custody & acknowledgments" },
  { icon: ScanLine, label: "QR & barcode scanning" },
  { icon: QrCode, label: "Dymo QR labels" },
  { icon: Camera, label: "Photos" },
  { icon: ClipboardCheck, label: "Physical counts" },
  { icon: Bell, label: "Alerts" },
  { icon: BarChart3, label: "Reports" },
  { icon: History, label: "Audit trail" },
  { icon: Users, label: "Roles & permissions" },
];

export function MarketingHome() {
  return (
    <MarketingLayout>
      <section className="mk-hero relative overflow-hidden border-b">
        <div className="mk-grid pointer-events-none absolute inset-0" aria-hidden />
        <div className="relative mx-auto grid max-w-6xl gap-14 px-4 pt-14 pb-24 sm:px-6 lg:grid-cols-[1fr_1.05fr] lg:items-center lg:pt-20 lg:pb-28">
          <div>
            <TaglinePill />
            <h1 className="mt-6 text-4xl font-semibold tracking-tight text-balance sm:text-5xl lg:text-[3.5rem] lg:leading-[1.05]">
              Know every device, every box of stock, and who has it.
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-muted-foreground">
              Nidus is a platform for IT teams. It starts with asset and inventory management: tracking, scanning, labels, custody, and
              counts. Each company runs on its own branded subdomain, and more of the IT toolkit is on the way.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link to="/contact">
                  Request access <ArrowRight aria-hidden />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link to="/features">Explore features</Link>
              </Button>
            </div>
            <p className="mt-4 text-sm text-muted-foreground">
              Company signup is by invitation right now.{" "}
              <Link to="/sign-in" search={{ company: "" }} className="font-medium text-foreground underline-offset-4 hover:underline">
                Already have a company? Sign in
              </Link>
            </p>
          </div>
          <AppWindowMock />
        </div>
      </section>

      <section aria-labelledby="today-heading" className="border-b bg-muted/30">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <h2 id="today-heading" className="text-center font-mono text-xs font-medium tracking-[0.18em] text-muted-foreground uppercase">
            In Nidus today
          </h2>
          <ul className="mt-8 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">
            {today.map((item) => (
              <li key={item.label} className="flex items-center gap-2.5 text-sm">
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
        <div className="grid gap-5 sm:grid-cols-2">
          <FeatureCard icon={Boxes} title="Asset & inventory tracking" to="/features/asset-inventory">
            Tagged devices and quantity stock across sites, rooms, and warehouses. Transfers, receipts, and approved adjustments run
            through one ledger.
          </FeatureCard>
          <FeatureCard icon={ScanLine} title="Mobile scanning & labels" to="/features/mobile-scanning">
            Scan QR and barcode labels with a phone camera, count stock offline, and print Dymo QR labels from the web or the field app.
          </FeatureCard>
          <FeatureCard icon={UserCheck} title="Custody & audit" to="/features/custody-audit">
            Assign devices to people, collect a signed acknowledgment, confirm returns, and keep an audit trail of every change.
          </FeatureCard>
          <FeatureCard icon={BarChart3} title="Reports & alerts" to="/features/reports-alerts">
            Six report families with Excel and PDF export, dashboards that respect permissions, and alerts that reach the right people.
          </FeatureCard>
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
              The Nidus field app reads asset tags, stock (SKU) labels, and location labels with the camera. A scan looks a code up. It
              never creates an asset on its own, so a stray barcode cannot pollute the catalog.
            </p>
            <CheckList
              className="mt-6"
              items={[
                <>QR, Code 128, Code 39, EAN, UPC, Data Matrix, and PDF417</>,
                <>Counts keep working offline and sync in batches later</>,
                <>Move stock and confirm locations by scanning each field</>,
              ]}
            />
            <Link to="/features/mobile-scanning" className="mt-6 inline-flex items-center gap-1 font-medium text-primary">
              See mobile scanning <ArrowRight aria-hidden className="size-4" />
            </Link>
          </Split>
          <Split
            reverse
            eyebrow="Label"
            title="Dymo QR labels without another app to manage"
            visual={<DymoLabelMock />}
          >
            <p>
              Print a QR label for an asset, a SKU, or a location straight from Nidus, sized for common Dymo LabelWriter stock. On a
              phone, print through the system print dialog or share a PDF to Dymo Connect.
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
                <strong>Audit trail</strong> for catalog, custody, stock, and admin changes
              </>,
            ]}
          />
        </Split>
      </Section>

      <Section muted eyebrow="White label" title="Your company, your subdomain, your brand">
        <Split
          title="Multi-tenant from the first line of code"
          visual={<TenantMock />}
        >
          <p>
            Each company gets its own address, such as <span className="font-mono text-sm text-foreground">acme.nidus.sh</span>, with
            its own name, logo, and colors. Catalogs, stock, people, and settings stay inside that company. A record from another company
            is simply not found.
          </p>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <MiniPoint icon={Palette} title="White-label branding">
              Your logo and colors across the company app.
            </MiniPoint>
            <MiniPoint icon={Fingerprint} title="Email & password by default">
              Microsoft Entra single sign-on is a paid add-on.
            </MiniPoint>
            <MiniPoint icon={ShieldCheck} title="Deny by default">
              No role means no access. Admins assign five roles.
            </MiniPoint>
            <MiniPoint icon={Layers} title="Isolated tenants">
              Queries load the company from the signed-in user.
            </MiniPoint>
          </div>
        </Split>
      </Section>

      <section className="border-b">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:py-24">
          <div>
            <Eyebrow>Built by IT, for IT</Eyebrow>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">Rules that come from running IT</h2>
            <p className="mt-4 text-lg leading-8 text-muted-foreground">
              Nidus is designed by people who have reconciled the stockroom at quarter end. The defaults favour a clean, trustworthy
              record over automation that guesses.
            </p>
            <Button asChild variant="outline" className="mt-8">
              <Link to="/about">Why we built Nidus</Link>
            </Button>
          </div>
          <ol className="grid gap-4">
            {[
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
            ].map((item, index) => (
              <li key={item.title} className="flex gap-4 rounded-2xl border bg-card p-6">
                <span className="font-mono text-sm font-semibold text-primary">0{index + 1}</span>
                <div>
                  <h3 className="font-semibold">{item.title}</h3>
                  <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{item.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <CtaBand />
    </MarketingLayout>
  );
}

function MiniPoint({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Palette;
  title: string;
  children: string;
}) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <Icon aria-hidden className="size-4 text-primary" />
      <h4 className="mt-2 text-sm font-semibold text-foreground">{title}</h4>
      <p className="mt-1 text-sm leading-6">{children}</p>
    </div>
  );
}
