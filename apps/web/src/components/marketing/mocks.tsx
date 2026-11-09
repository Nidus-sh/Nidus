/**
 * Illustrations built from HTML, CSS, and inline SVG so marketing pages ship no
 * raster screenshots. Every mock is decorative (aria-hidden) and uses sample data.
 */
import {
  BarChart3,
  Boxes,
  Camera,
  CheckCircle2,
  LayoutDashboard,
  MapPin,
  Package,
  Printer,
  Radar,
  ScanLine,
  Search,
  ShieldCheck,
  Signature,
  Users,
} from "lucide-react";
import { useMemo } from "react";
import { renderSVG } from "uqr";
import { BrandMark } from "~/components/brand-mark";
import { cn } from "~/lib/utils";

function Qr({ value, className }: { value: string; className?: string }) {
  const svg = useMemo(
    () => renderSVG(value, { border: 1, whiteColor: "#ffffff", blackColor: "#18181b" }),
    [value],
  );
  return <span className={cn("block [&>svg]:size-full", className)} dangerouslySetInnerHTML={{ __html: svg }} />;
}

function StatusPill({ tone, children }: { tone: "green" | "amber" | "slate" | "teal"; children: string }) {
  const tones = {
    green: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    amber: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
    slate: "bg-slate-500/12 text-slate-600 dark:text-slate-300",
    teal: "bg-primary/12 text-primary",
  } as const;
  return <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", tones[tone])}>{children}</span>;
}

const rows = [
  { tag: "LAP-1042", name: "Field laptop", loc: "HQ · IT room", status: "Assigned", tone: "teal", holder: "A. Okonkwo", hue: "from-sky-400 to-indigo-500" },
  { tag: "MON-220", name: "27\" display", loc: "HQ · Floor 2", status: "In stock", tone: "green", holder: "—", hue: "from-emerald-400 to-teal-600" },
  { tag: "PHN-018", name: "Handset", loc: "Warehouse", status: "Pending sign", tone: "amber", holder: "M. Chen", hue: "from-amber-300 to-orange-500" },
  { tag: "DCK-311", name: "USB-C dock", loc: "Branch · Austin", status: "In stock", tone: "green", holder: "—", hue: "from-fuchsia-400 to-purple-600" },
] as const;

const mockNav = [
  { label: "Overview", items: [{ icon: LayoutDashboard, name: "Dashboard", active: false }] },
  {
    label: "Catalog",
    items: [
      { icon: Boxes, name: "Assets", active: true },
      { icon: Package, name: "Inventory", active: false },
      { icon: MapPin, name: "Locations", active: false },
    ],
  },
  {
    label: "Operations",
    items: [
      { icon: Radar, name: "Discovery", active: false },
      { icon: Users, name: "People", active: false },
      { icon: BarChart3, name: "Reports", active: false },
    ],
  },
];

const mockStats = [
  { label: "Active assets", value: "1,284", warn: false },
  { label: "Assigned", value: "912", warn: false },
  { label: "In stock", value: "318", warn: false },
  { label: "In repair", value: "7", warn: true },
];

/** The company app as it looks today: floating sidebar, page header, stat tiles, and a table. */
export function AppWindowMock({ className, withPhone = true }: { className?: string; withPhone?: boolean }) {
  return (
    <div aria-hidden className={cn("relative", className)}>
      <div className="overflow-hidden rounded-2xl border bg-background shadow-2xl shadow-primary/10 ring-1 ring-black/5">
        <div className="flex items-center gap-3 border-b bg-muted/50 px-4 py-2.5">
          <div className="flex gap-1.5">
            <span className="size-2.5 rounded-full bg-[#ff5f57]" />
            <span className="size-2.5 rounded-full bg-[#febc2e]" />
            <span className="size-2.5 rounded-full bg-[#28c840]" />
          </div>
          <div className="mx-auto flex min-w-0 items-center gap-1.5 rounded-md border bg-background px-3 py-1 font-mono text-[11px] text-muted-foreground">
            <ShieldCheck className="size-3 text-primary" />
            acme.nidus.sh/assets
          </div>
        </div>
        <div className="flex gap-3 p-2 text-left sm:p-3">
          <div className="hidden w-44 shrink-0 flex-col gap-3 rounded-xl border bg-sidebar p-2.5 text-[12px] text-sidebar-foreground shadow-sm md:flex">
            <div className="flex items-center gap-2 px-1">
              <span className="inline-flex size-7 items-center justify-center rounded-md bg-[#e8573f] text-[11px] font-bold text-white">
                A
              </span>
              <span className="grid leading-tight">
                <span className="font-mono text-[9px] tracking-[0.16em] text-sidebar-primary uppercase">Acme IT</span>
                <span className="text-[12px] font-medium">Acme Corp</span>
              </span>
            </div>
            <div className="flex items-center gap-1.5 rounded-md border bg-background/60 px-2 py-1 text-[11px] text-muted-foreground">
              <Search className="size-3" /> Search…
              <span className="ml-auto rounded border px-1 font-mono text-[9px]">Ctrl K</span>
            </div>
            {mockNav.map((section) => (
              <div key={section.label} className="grid gap-0.5">
                <span className="px-2 pb-0.5 text-[10px] font-medium text-sidebar-foreground/60">{section.label}</span>
                {section.items.map((item) => (
                  <span
                    key={item.name}
                    className={cn(
                      "flex items-center gap-2 rounded-md px-2 py-1.5",
                      item.active ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "",
                    )}
                  >
                    <item.icon className="size-3.5" />
                    {item.name}
                  </span>
                ))}
              </div>
            ))}
          </div>
          <div className="@container min-w-0 flex-1 p-1 sm:p-2">
            <p className="text-[10px] text-muted-foreground">Acme Corp</p>
            <div className="mt-1 flex items-end justify-between gap-3">
              <div className="min-w-0">
                <p className="text-base font-semibold tracking-tight">Assets</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  Tagged equipment the company owns, where it is, and who has it.
                </p>
              </div>
              <span className="shrink-0 rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground">
                + New asset
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 @lg:grid-cols-4">
              {mockStats.map((stat, index) => (
                <div
                  key={stat.label}
                  className={cn("rounded-lg border bg-card p-2.5", index === 0 ? "border-primary ring-1 ring-primary" : "")}
                >
                  <p className="text-[10px] text-muted-foreground">{stat.label}</p>
                  <p className={cn("mt-0.5 text-lg font-semibold tabular-nums", stat.warn ? "text-amber-600 dark:text-amber-400" : "")}>
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <span className="flex flex-1 items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] text-muted-foreground sm:max-w-48">
                <Search className="size-3" /> Search tag, serial, or name
              </span>
              <span className="hidden rounded-md border px-2 py-1 text-[11px] text-muted-foreground sm:block">Any status</span>
            </div>
            <div className="mt-2 overflow-hidden rounded-lg border text-[11px]">
              <div className="grid grid-cols-[4.5rem_1fr_5.5rem] gap-2 border-b bg-muted/40 px-3 py-1.5 font-medium text-muted-foreground @lg:grid-cols-[4.5rem_1fr_5.5rem_6rem]">
                <span>Tag</span>
                <span>Name</span>
                <span>Status</span>
                <span className="hidden @lg:block">With</span>
              </div>
              {rows.map((row, index) => (
                <div
                  key={row.tag}
                  className={cn(
                    "grid grid-cols-[4.5rem_1fr_5.5rem] items-center gap-2 px-3 py-2 @lg:grid-cols-[4.5rem_1fr_5.5rem_6rem]",
                    index ? "border-t" : "",
                  )}
                >
                  <span className="font-mono">{row.tag}</span>
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{row.name}</span>
                    <span className="text-muted-foreground"> · {row.loc}</span>
                  </span>
                  <span>
                    <StatusPill tone={row.tone}>{row.status}</StatusPill>
                  </span>
                  <span className="hidden truncate text-muted-foreground @lg:block">{row.holder}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      {withPhone ? <PhoneScanMock className="absolute -right-3 -bottom-10 hidden w-40 sm:block lg:-right-8" compact /> : null}
    </div>
  );
}

export function PhoneScanMock({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <div aria-hidden className={cn("rounded-[2rem] border-[6px] border-[#18181b] bg-[#18181b] shadow-2xl", className)}>
      <div className="overflow-hidden rounded-[1.55rem] bg-[#1f1f23] text-white">
        <div className="flex items-center justify-between px-4 pt-2.5 pb-1 text-[9px] text-white/60">
          <span>9:41</span>
          <span className="h-3 w-12 rounded-full bg-black/60" />
          <span>5G</span>
        </div>
        <div className="px-3 pb-3">
          <p className={cn("font-semibold", compact ? "text-[11px]" : "text-sm")}>Scan a label</p>
          <div className="relative mt-2 aspect-square overflow-hidden rounded-xl bg-gradient-to-br from-[#2a2a2e] to-[#111113]">
            <div className="absolute inset-[18%] rounded-lg bg-white p-1.5">
              <Qr value="LAP-1042" />
            </div>
            <span className="absolute top-[12%] left-[12%] size-5 rounded-tl-lg border-t-2 border-l-2 border-[#fbbf24]" />
            <span className="absolute top-[12%] right-[12%] size-5 rounded-tr-lg border-t-2 border-r-2 border-[#fbbf24]" />
            <span className="absolute bottom-[12%] left-[12%] size-5 rounded-bl-lg border-b-2 border-l-2 border-[#fbbf24]" />
            <span className="absolute right-[12%] bottom-[12%] size-5 rounded-br-lg border-r-2 border-b-2 border-[#fbbf24]" />
            <span className="mk-scanline absolute inset-x-[14%] h-0.5 rounded-full bg-[#fbbf24] shadow-[0_0_12px_#fbbf24]" />
          </div>
          <div className="mt-2 rounded-lg bg-white/8 p-2">
            <p className="font-mono text-[10px] text-[#fbbf24]">LAP-1042</p>
            <p className={cn("text-white/80", compact ? "text-[9px]" : "text-xs")}>Field laptop · Assigned to A. Okonkwo</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DymoLabelMock({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("relative", className)}>
      <div className="mx-auto flex aspect-[2.25/1.25] w-full max-w-sm items-center gap-4 rounded-lg border border-black/10 bg-white p-4 text-[#18181b] shadow-xl ring-1 ring-black/5">
        <Qr value="LAP-1042" className="h-full shrink-0 aspect-square" />
        <div className="min-w-0">
          <p className="font-mono text-xl font-semibold tracking-tight">LAP-1042</p>
          <p className="mt-1 text-sm text-[#18181b]/70">Field laptop</p>
          <p className="mt-3 flex items-center gap-1.5 text-[11px] text-[#18181b]/60">
            <BrandMark className="size-3.5 text-[#f59e0b]" /> Acme IT
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap justify-center gap-2 text-[11px] text-muted-foreground">
        {["30334 · 2¼″ × 1¼″", "30336 · 1″ × 2⅛″", "30252 · 1⅛″ × 3½″", "30347 · 1″ × 1½″", "30333 · ½″ × 1″ (2-up)"].map((size) => (
          <span key={size} className="rounded-full border bg-card px-2.5 py-1 font-mono">
            {size}
          </span>
        ))}
      </div>
    </div>
  );
}

export function CustodyMock({ className }: { className?: string }) {
  const steps = [
    { icon: Package, title: "Assigned by IT", detail: "LAP-1042 → A. Okonkwo", done: true },
    { icon: Signature, title: "Acknowledgment signed", detail: "Typed name · 09:14", done: true },
    { icon: MapPin, title: "Location confirmed", detail: "HQ · IT room", done: true },
    { icon: CheckCircle2, title: "Returned to stock", detail: "Waiting for return", done: false },
  ];
  return (
    <div aria-hidden className={cn("rounded-2xl border bg-card p-5 shadow-lg shadow-primary/5", className)}>
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">Custody · LAP-1042</p>
        <StatusPill tone="teal">Handoff complete</StatusPill>
      </div>
      <ol className="mt-5 grid gap-4">
        {steps.map((step) => (
          <li key={step.title} className="flex items-start gap-3">
            <span
              className={cn(
                "inline-flex size-8 shrink-0 items-center justify-center rounded-full",
                step.done ? "bg-primary text-primary-foreground" : "border border-dashed text-muted-foreground",
              )}
            >
              <step.icon className="size-4" />
            </span>
            <span>
              <span className={cn("block text-sm font-medium", step.done ? "" : "text-muted-foreground")}>{step.title}</span>
              <span className="block text-xs text-muted-foreground">{step.detail}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-5 rounded-lg bg-muted/60 px-3 py-2 font-mono text-[11px] text-muted-foreground">
        audit · custody.acknowledgment_signed · by A. Okonkwo
      </div>
    </div>
  );
}

export function CountMock({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("rounded-2xl border bg-card p-5 shadow-lg shadow-primary/5", className)}>
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">Count · Warehouse</p>
        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
          Offline · 128 lines queued
        </span>
      </div>
      <div className="mt-4 grid gap-2 text-sm">
        {[
          ["SKU:CBL-USBC", "Expected 40 · Counted 38", "Variance −2"],
          ["SKU:KBD-STD", "Expected 12 · Counted 12", "Match"],
          ["ZZ-991", "Unknown code", "Unresolved"],
        ].map(([code, detail, result]) => (
          <div key={code} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
            <span>
              <span className="block font-mono text-[11px] font-medium">{code}</span>
              <span className="block text-xs text-muted-foreground">{detail}</span>
            </span>
            <span className="text-xs text-muted-foreground">{result}</span>
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
        <ScanLine className="size-4 text-primary" /> Syncs in batches when the connection returns
      </div>
    </div>
  );
}

export function ReportMock({ className }: { className?: string }) {
  const bars = [62, 80, 45, 92, 70, 55, 88];
  return (
    <div aria-hidden className={cn("rounded-2xl border bg-card p-5 shadow-lg shadow-primary/5", className)}>
      <div className="grid grid-cols-3 gap-3">
        {[
          ["Active assets", "1,284"],
          ["Pending acks", "7"],
          ["Warranty < 30d", "19"],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-muted/60 p-3">
            <p className="text-[11px] text-muted-foreground">{label}</p>
            <p className="mt-1 text-xl font-semibold tracking-tight">{value}</p>
          </div>
        ))}
      </div>
      <div className="mt-5 flex h-28 items-end gap-2">
        {bars.map((height, index) => (
          <span
            key={index}
            className="flex-1 rounded-t-md bg-gradient-to-t from-primary/70 to-[#fbbf24]"
            style={{ height: `${height}%` }}
          />
        ))}
      </div>
      <div className="mt-4 flex gap-2 text-[11px]">
        <span className="rounded-md border px-2 py-1">Export · Excel</span>
        <span className="rounded-md border px-2 py-1">Export · PDF</span>
      </div>
    </div>
  );
}

export function TenantMock({ className }: { className?: string }) {
  const tenants = [
    { host: "acme.nidus.sh", name: "Acme IT", color: "#e8573f" },
    { host: "northwind.nidus.sh", name: "Northwind", color: "#3b6fe0" },
    { host: "contoso.nidus.sh", name: "Contoso", color: "#8a4fd8" },
  ];
  return (
    <div aria-hidden className={cn("grid gap-3", className)}>
      {tenants.map((tenant, index) => (
        <div
          key={tenant.host}
          className="flex items-center gap-4 rounded-xl border bg-card p-4 shadow-sm"
          style={{ marginLeft: `${index * 1.25}rem` }}
        >
          <span
            className="inline-flex size-10 items-center justify-center rounded-lg text-base font-bold text-white"
            style={{ background: tenant.color }}
          >
            {tenant.name[0]}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{tenant.name}</span>
            <span className="block font-mono text-xs text-muted-foreground">{tenant.host}</span>
          </span>
          <span className="h-2 w-16 rounded-full" style={{ background: tenant.color, opacity: 0.85 }} />
        </div>
      ))}
    </div>
  );
}

export function PhotoMock({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("rounded-2xl border bg-card p-5 shadow-lg shadow-primary/5", className)}>
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">Photos · MON-220</p>
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          <Camera className="size-3.5" /> Take photo
        </span>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {["from-emerald-300 to-teal-600", "from-slate-300 to-slate-500", "from-sky-300 to-blue-600"].map((hue, index) => (
          <div key={hue} className={cn("relative aspect-square rounded-lg bg-gradient-to-br", hue, index === 0 ? "ring-2 ring-primary ring-offset-2 ring-offset-card" : "")}>
            {index === 0 ? (
              <span className="absolute bottom-1.5 left-1.5 rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white">Preview</span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

export function PrintMock({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-sm", className)}>
      <Printer className="size-4 text-primary" />
      <span className="flex-1">LabelWriter 550 · 30334 · DYMO Connect</span>
      <span className="rounded-md bg-primary px-2 py-0.5 text-xs text-primary-foreground">Print</span>
    </div>
  );
}

export function AlertsMock({ className }: { className?: string }) {
  const alerts = [
    { title: "Reliability review opened", detail: "LAP-1042 · 5 tickets in 90 days", urgent: true, via: "Inbox · Teams" },
    { title: "Acknowledgment reminder", detail: "PHN-018 · unsigned for 24 hours", urgent: true, via: "Inbox · Email" },
    { title: "Warranty expiring", detail: "19 assets in the next 30 days", urgent: false, via: "Daily digest" },
  ];
  return (
    <div aria-hidden className={cn("rounded-2xl border bg-card p-5 shadow-lg shadow-primary/5", className)}>
      <p className="text-sm font-semibold">Alerts</p>
      <div className="mt-4 grid gap-2">
        {alerts.map((alert) => (
          <div key={alert.title} className="flex items-start gap-3 rounded-lg border px-3 py-2.5">
            <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", alert.urgent ? "bg-amber-500" : "bg-primary")} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{alert.title}</span>
              <span className="block text-xs text-muted-foreground">{alert.detail}</span>
            </span>
            <span className="shrink-0 text-[11px] text-muted-foreground">{alert.via}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
