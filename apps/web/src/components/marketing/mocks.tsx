/**
 * Illustrations built from HTML, CSS, and inline SVG so marketing pages ship no
 * raster screenshots. Every mock is decorative (aria-hidden) and uses sample data.
 */
import { Camera, CheckCircle2, MapPin, Package, Printer, ScanLine, ShieldCheck, Signature } from "lucide-react";
import { useMemo } from "react";
import { renderSVG } from "uqr";
import { BrandMark } from "~/components/brand-mark";
import { cn } from "~/lib/utils";

function Qr({ value, className }: { value: string; className?: string }) {
  const svg = useMemo(
    () => renderSVG(value, { border: 1, whiteColor: "#ffffff", blackColor: "#0d2421" }),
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

export function AppWindowMock({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("relative", className)}>
      <div className="absolute -inset-6 -z-10 rounded-[2rem] bg-gradient-to-br from-primary/25 via-transparent to-[#7ecfc4]/25 blur-2xl" />
      <div className="overflow-hidden rounded-2xl border bg-card shadow-2xl shadow-primary/10">
        <div className="flex items-center gap-3 border-b bg-muted/60 px-4 py-2.5">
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
        <div className="grid grid-cols-[9.5rem_1fr] max-sm:grid-cols-1">
          <div className="flex flex-col gap-1 border-r bg-[#143531] p-3 text-[12px] text-white/70 max-sm:hidden">
            <div className="mb-3 flex items-center gap-2 px-1 text-white">
              <span className="inline-flex size-6 items-center justify-center rounded-md bg-[#e8573f] text-[11px] font-bold">A</span>
              <span className="font-semibold">Acme IT</span>
            </div>
            {["Dashboard", "Assets", "Inventory", "Locations", "People", "Reports"].map((item) => (
              <span key={item} className={cn("rounded-md px-2 py-1.5", item === "Assets" ? "bg-white/12 text-white" : "")}>
                {item}
              </span>
            ))}
          </div>
          <div className="min-w-0 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold">Assets</p>
                <p className="text-[11px] text-muted-foreground">1,284 active · 37 archived</p>
              </div>
              <span className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground">New asset</span>
            </div>
            <div className="mt-4 overflow-hidden rounded-lg border">
              {rows.map((row, index) => (
                <div key={row.tag} className={cn("flex items-center gap-3 px-3 py-2.5 text-[12px]", index ? "border-t" : "")}>
                  <span className={cn("size-8 shrink-0 rounded-md bg-gradient-to-br", row.hue)} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-mono text-[11px] font-medium">{row.tag}</span>
                    <span className="block truncate text-muted-foreground">{row.name} · {row.loc}</span>
                  </span>
                  <span className="hidden text-muted-foreground sm:block">{row.holder}</span>
                  <StatusPill tone={row.tone}>{row.status}</StatusPill>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <PhoneScanMock className="absolute -right-3 -bottom-10 hidden w-40 sm:block lg:-right-8" compact />
    </div>
  );
}

export function PhoneScanMock({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <div aria-hidden className={cn("rounded-[2rem] border-[6px] border-[#0d2421] bg-[#0d2421] shadow-2xl", className)}>
      <div className="overflow-hidden rounded-[1.55rem] bg-[#102c28] text-white">
        <div className="flex items-center justify-between px-4 pt-2.5 pb-1 text-[9px] text-white/60">
          <span>9:41</span>
          <span className="h-3 w-12 rounded-full bg-black/60" />
          <span>5G</span>
        </div>
        <div className="px-3 pb-3">
          <p className={cn("font-semibold", compact ? "text-[11px]" : "text-sm")}>Scan a label</p>
          <div className="relative mt-2 aspect-square overflow-hidden rounded-xl bg-gradient-to-br from-[#1d3f3a] to-[#0b1f1c]">
            <div className="absolute inset-[18%] rounded-lg bg-white p-1.5">
              <Qr value="LAP-1042" />
            </div>
            <span className="absolute top-[12%] left-[12%] size-5 rounded-tl-lg border-t-2 border-l-2 border-[#7ecfc4]" />
            <span className="absolute top-[12%] right-[12%] size-5 rounded-tr-lg border-t-2 border-r-2 border-[#7ecfc4]" />
            <span className="absolute bottom-[12%] left-[12%] size-5 rounded-bl-lg border-b-2 border-l-2 border-[#7ecfc4]" />
            <span className="absolute right-[12%] bottom-[12%] size-5 rounded-br-lg border-r-2 border-b-2 border-[#7ecfc4]" />
            <span className="mk-scanline absolute inset-x-[14%] h-0.5 rounded-full bg-[#7ecfc4] shadow-[0_0_12px_#7ecfc4]" />
          </div>
          <div className="mt-2 rounded-lg bg-white/8 p-2">
            <p className="font-mono text-[10px] text-[#7ecfc4]">LAP-1042</p>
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
      <div className="mx-auto flex aspect-[2.25/1.25] w-full max-w-sm items-center gap-4 rounded-lg border border-black/10 bg-white p-4 text-[#0d2421] shadow-xl ring-1 ring-black/5">
        <Qr value="LAP-1042" className="h-full shrink-0 aspect-square" />
        <div className="min-w-0">
          <p className="font-mono text-xl font-semibold tracking-tight">LAP-1042</p>
          <p className="mt-1 text-sm text-[#0d2421]/70">Field laptop</p>
          <p className="mt-3 flex items-center gap-1.5 text-[11px] text-[#0d2421]/60">
            <BrandMark className="size-3.5 text-[#1f8a7b]" /> Acme IT
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap justify-center gap-2 text-[11px] text-muted-foreground">
        {["30334 · 2¼″ × 1¼″", "30336 · 1″ × 2⅛″", "30252 · 1⅛″ × 3½″", "30347 · 1″ × 1½″"].map((size) => (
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
            className="flex-1 rounded-t-md bg-gradient-to-t from-primary/70 to-[#7ecfc4]"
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
      <span className="flex-1">Print label · Dymo 30334</span>
      <span className="rounded-md bg-primary px-2 py-0.5 text-xs text-primary-foreground">Print</span>
    </div>
  );
}

export function AlertsMock({ className }: { className?: string }) {
  const alerts = [
    { title: "Reliability review opened", detail: "LAP-1042 · 5 tickets in 90 days", urgent: true, via: "Teams · Push" },
    { title: "Acknowledgment reminder", detail: "PHN-018 · unsigned for 24 hours", urgent: true, via: "Email · Push" },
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
