import { Link } from "@tanstack/react-router";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { MarketingFooter, MarketingHeader } from "~/components/marketing/site-header";

const features = [
  {
    title: "Asset lifecycle",
    body: "Tags are the business key inside a company. Archive is soft. Serial numbers stay optional and are not the identity of the device.",
  },
  {
    title: "Check-in, check-out, and acknowledgments",
    body: "Assignment records who holds a device. The handoff is complete when that person signs, with a typed name or a drawn signature.",
  },
  {
    title: "Transfers and receipts",
    body: "Stock moves through one ledger. A confirmed transfer updates both locations, and a shortfall is a discrepancy instead of a silent balance change.",
  },
  {
    title: "Audits and counts",
    body: "A field count can be typed or scanned and kept offline until sync. Unknown codes stay unresolved. On-hand changes only after someone approves an adjustment.",
  },
  {
    title: "Barcode and QR labels",
    body: "Labels carry the asset tag, a SKU code, or a location code. Scanning looks the code up. It does not create an asset.",
  },
  {
    title: "Reporting",
    body: "Inventory, custody, stock, discovery, reliability, and a financial snapshot. Exports are generated in the app, on demand.",
  },
  {
    title: "Roles assigned in Nidus",
    body: "Admins assign Admin, Manager, Tech, Inventory, or Viewer directly. Companies with the Entra single sign-on add-on can instead map security group object IDs to those roles. No role means no access.",
  },
  {
    title: "Isolation and white-label branding",
    body: "Each company has its own catalog and colors. A record from another company is not found. The owner can recover access with a separate password and verification code.",
  },
];

const steps = [
  {
    title: "Reserve a subdomain",
    body: "Name the company, choose a slug, and set the first owner password. Microsoft Entra single sign-on is an optional paid add-on you can tick on the same form.",
  },
  {
    title: "First owner sign-in",
    body: "The owner signs in with email and password and becomes the admin, then adds people and assigns roles. With the Entra add-on, the first directory sign-in takes that role instead.",
  },
  {
    title: "Add people and connect sources",
    body: "Assign roles in Nidus, or map Entra groups when single sign-on is on. Intune, Datto, and Freshdesk can suggest devices and tickets. They do not create the official asset on their own.",
  },
  {
    title: "Run custody, counts, and reports",
    body: "Assign devices, collect acknowledgments, confirm transfers, sync counts, and export the six report families from the same company.",
  },
];

const faqs = [
  {
    q: "Who can sign in to a company?",
    a: "Company users sign in with email and password for their company. Companies that add Microsoft Entra single sign-on (a paid add-on) sign in with Microsoft instead, and roles can come from Entra groups. The company owner can also enroll a separate recovery password and verification code for break-glass access.",
  },
  {
    q: "Does discovery create assets?",
    a: "Not by default. Hourly sync writes a queue. A person with permission approves a new asset or a link. The same rule applies to a barcode scan and to a count of an unknown code.",
  },
  {
    q: "What happens when Intune or Datto stops seeing a device?",
    a: "The asset is flagged as absent from the source. Status and archive stay as they are until a person changes them.",
  },
  {
    q: "How is one company kept out of another?",
    a: "Every customer record is stored with its company. Queries load the company from the signed-in user. Clients do not choose a tenant id. Another company’s document returns the same not-found result as a missing one.",
  },
  {
    q: "Is there a price list?",
    a: "No public plans are published here. Start a company to provision a subdomain, or sign in if the company already exists. A platform operator can set an internal label and optional ceilings later.",
  },
  {
    q: "Where do platform operators sign in?",
    a: "Operators sign in at /platform on the marketing site. admin and platform subdomains open the same console and are not companies. The account is email, a password, and a verification app or a passkey. It is not a company user.",
  },
];

export function MarketingLanding() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <MarketingHeader />
      <main id="content">
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:py-24">
          <div>
            <p className="font-mono text-xs tracking-[0.18em] text-muted-foreground uppercase">
              IT asset management for each company
            </p>
            <h1 className="mt-4 max-w-xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
              Tagged devices and stock, with a person on every custody change.
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-8 text-muted-foreground">
              Stand up a company on its own subdomain and sign in with email and password. Microsoft Entra single sign-on is an optional add-on. Intune and Datto can suggest a device. They do not create it, assign it, or retire it when the source goes quiet.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link to="/start">Start a company</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link to="/sign-in" search={{ company: "" }}>
                  Find your company
                </Link>
              </Button>
            </div>
          </div>
          <ProductMock />
        </section>

        <section className="border-y bg-muted/40">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:px-6 md:grid-cols-3">
            <Principle title="Approval before an official asset">
              A source sync and a scan can propose a match. The catalog changes when a person confirms it.
            </Principle>
            <Principle title="Deny by default">
              Email and display name never authorize. An assigned Nidus role does.
            </Principle>
            <Principle title="One company at a time">
              Catalog, stock, branding, and the directory app stay inside that company.
            </Principle>
          </div>
        </section>

        <section id="product" className="scroll-mt-20 mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="text-3xl font-semibold tracking-tight">What the product actually does</h2>
            <p className="mt-3 text-muted-foreground">
              These are the workflows in the app today, not a roadmap. Defaults keep a person in the loop until a platform operator changes a tenet.
            </p>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2">
            {features.map((feature) => (
              <Card key={feature.title}>
                <CardHeader>
                  <CardTitle className="text-lg">{feature.title}</CardTitle>
                  <CardDescription className="text-sm leading-6">{feature.body}</CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        </section>

        <section id="how" className="scroll-mt-20 border-t bg-muted/30">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <h2 className="text-3xl font-semibold tracking-tight">How a company gets started</h2>
            <ol className="mt-10 grid gap-6 md:grid-cols-2">
              {steps.map((step, index) => (
                <li key={step.title} className="rounded-xl border bg-card p-6">
                  <p className="font-mono text-xs tracking-[0.16em] text-primary uppercase">Step {index + 1}</p>
                  <h3 className="mt-3 text-lg font-semibold">{step.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="security" className="scroll-mt-20">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight">Security and trust</h2>
              <p className="mt-3 text-muted-foreground">
                The same rules apply on every company host. The marketing site does not wear a tenant brand.
              </p>
            </div>
            <ul className="grid gap-3">
              <TrustItem title="Company-scoped sign-in">
                Email and password work only for the company they were set in. Optional Entra single sign-on uses the authorization code with PKCE; a tenant or issuer mismatch drops Entra grants.
              </TrustItem>
              <TrustItem title="Secrets stay write-only">
                Client secrets, recovery passwords, and verification seeds are not returned to the console after they are saved. Audit snapshots store a flag and the last four characters, not the secret.
              </TrustItem>
              <TrustItem title="Owner recovery is break-glass">
                One owner per company. Recovery is a password and a verification code for that company only.
              </TrustItem>
              <TrustItem title="Operators are a separate door">
                Platform operators are not company users. Mutating actions are confirmed and written to the audit log. Failed operator sign-in attempts back off instead of staying silent.
              </TrustItem>
            </ul>
          </div>
        </section>

        <section className="border-t bg-muted/30" aria-label="Product preview">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 py-20 sm:px-6 lg:grid-cols-2">
            <CustodyMock />
            <CountMock />
          </div>
        </section>

        <section className="border-t">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-16 sm:px-6 md:flex-row md:items-center md:justify-between">
            <div className="max-w-xl">
              <h2 className="text-3xl font-semibold tracking-tight">Get a company subdomain</h2>
              <p className="mt-3 text-muted-foreground">
                There is no public price list. Provision the company, then sign in on that host. If signup is closed, the form tells you before you submit.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button asChild>
                <Link to="/start">Start a company</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/sign-in" search={{ company: "" }}>
                  I already have a company
                </Link>
              </Button>
            </div>
          </div>
        </section>

        <section id="faq" className="scroll-mt-20 border-t">
          <div className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
            <h2 className="text-3xl font-semibold tracking-tight">Questions</h2>
            <div className="mt-8 divide-y rounded-xl border">
              {faqs.map((item) => (
                <details key={item.q} className="group px-5 py-4">
                  <summary className="cursor-pointer list-none font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                    <span className="flex items-center justify-between gap-4">
                      {item.q}
                      <span aria-hidden className="text-muted-foreground group-open:rotate-45">+</span>
                    </span>
                  </summary>
                  <p className="pt-3 text-sm leading-6 text-muted-foreground">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>
      <MarketingFooter />
    </div>
  );
}

function Principle({ title, children }: { title: string; children: string }) {
  return (
    <div>
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">{children}</p>
    </div>
  );
}

function TrustItem({ title, children }: { title: string; children: string }) {
  return (
    <li className="rounded-xl border bg-card px-5 py-4">
      <h3 className="font-medium">{title}</h3>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">{children}</p>
    </li>
  );
}

function ProductMock() {
  return (
    <div aria-hidden className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <p className="font-mono text-[11px] tracking-[0.16em] text-muted-foreground uppercase">Example company · Assets</p>
        <Badge variant="secondary">In stock</Badge>
      </div>
      <div className="grid grid-cols-[1.2fr_0.8fr_0.7fr] gap-2 px-4 py-2 text-[11px] tracking-wide text-muted-foreground uppercase">
        <span>Tag</span>
        <span>Status</span>
        <span>Holder</span>
      </div>
      <MockRow tag="LAP-1042" name="Field laptop" status="Assigned" holder="A. Okonkwo" />
      <MockRow tag="MON-220" name="Docking display" status="In stock" holder="—" />
      <MockRow tag="PHN-018" name="Handset" status="Pending sign" holder="M. Chen" />
      <div className="border-t bg-muted/40 px-4 py-3 text-xs leading-5 text-muted-foreground">
        Suggested from Intune. Not an assignment until someone confirms it and the assignee signs.
      </div>
    </div>
  );
}

function MockRow({ tag, name, status, holder }: { tag: string; name: string; status: string; holder: string }) {
  return (
    <div className="grid grid-cols-[1.2fr_0.8fr_0.7fr] items-center gap-2 border-t px-4 py-3 text-sm">
      <span>
        <span className="font-mono text-xs">{tag}</span>
        <span className="mt-0.5 block text-muted-foreground">{name}</span>
      </span>
      <span>{status}</span>
      <span className="text-muted-foreground">{holder}</span>
    </div>
  );
}

function CustodyMock() {
  return (
    <Card aria-hidden>
      <CardHeader>
        <CardTitle>Acknowledgment</CardTitle>
        <CardDescription>The handoff stays open until the assignee signs.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="flex items-center justify-between rounded-lg border px-3 py-2">
          <span className="font-mono text-xs">LAP-1042</span>
          <Badge variant="outline">Pending</Badge>
        </div>
        <p className="text-muted-foreground">Legal text version assignment-ack-v1. Evidence is the typed name or the drawn stroke, plus the time.</p>
      </CardContent>
    </Card>
  );
}

function CountMock() {
  return (
    <Card aria-hidden>
      <CardHeader>
        <CardTitle>Count sync</CardTitle>
        <CardDescription>Unknown codes are kept. Stock is not invented.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        <div className="flex justify-between rounded-lg border px-3 py-2">
          <span className="font-mono text-xs">SKU:CBL-6</span>
          <span>Variance 2</span>
        </div>
        <div className="flex justify-between rounded-lg border px-3 py-2">
          <span className="font-mono text-xs">ZZ-991</span>
          <span className="text-muted-foreground">Unresolved</span>
        </div>
      </CardContent>
    </Card>
  );
}
