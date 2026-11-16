import { Link } from "@tanstack/react-router";
import { useSignupCta } from "~/lib/signup-cta";
import { ArrowRight, BarChart3, Boxes, ChevronDown, Menu, ScanLine, UserCheck, X } from "lucide-react";
import type { ReactNode } from "react";
import { BrandLockup } from "~/components/brand-mark";
import { ThemeToggle } from "~/components/theme-toggle";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "~/components/ui/sheet";
import { TAGLINE } from "~/lib/seo";

type NavItem = { to: string; label: string };

const primaryNav: NavItem[] = [
  { to: "/doc", label: "Docs" },
  { to: "/security", label: "Security" },
  { to: "/pricing", label: "Pricing" },
  { to: "/about", label: "About" },
  { to: "/contact", label: "Contact" },
];

const featureNav = [
  { to: "/features/asset-inventory", label: "Asset & inventory tracking", hint: "Devices, stock, and one ledger", icon: Boxes },
  { to: "/features/mobile-scanning", label: "Mobile scanning & labels", hint: "Camera scans and DYMO QR labels", icon: ScanLine },
  { to: "/features/custody-audit", label: "Custody & audit", hint: "Signed handoffs and a full trail", icon: UserCheck },
  { to: "/features/reports-alerts", label: "Reports & alerts", hint: "Exports, dashboards, and an alert inbox", icon: BarChart3 },
] as const;

const navLinkClass =
  "rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[status=active]:text-foreground data-[status=active]:font-medium";

/** Floating bar, the same shape as the app's floating sidebar. */
export function MarketingHeader() {
  const cta = useSignupCta();
  return (
    <header className="sticky top-0 z-40 px-3 pt-3 sm:px-4">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-1 rounded-xl border bg-background/80 pr-2 pl-3 shadow-sm backdrop-blur-md supports-[backdrop-filter]:bg-background/65">
        <Link
          to="/"
          aria-label="Nidus home"
          className="mr-3 flex items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BrandLockup />
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-0.5 lg:flex">
          <FeaturesMenu />
          {primaryNav.map((item) => (
            <Link key={item.to} to={item.to} className={navLinkClass}>
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1.5">
          <ThemeToggle />
          <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
            <Link to="/sign-in">Sign in</Link>
          </Button>
          <Button asChild variant="outline" size="sm" className="hidden md:inline-flex">
            <Link to="/demo">Live demo</Link>
          </Button>
          <Button asChild size="sm" className="hidden sm:inline-flex">
            <Link to={cta.to}>
              {cta.label} <ArrowRight aria-hidden />
            </Link>
          </Button>
          <MobileMenu />
        </div>
      </div>
    </header>
  );
}

function FeaturesMenu() {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger className={`${navLinkClass} inline-flex items-center gap-1 data-[state=open]:text-foreground`}>
        Features
        <ChevronDown aria-hidden className="size-3.5 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={10} className="w-80 p-1.5">
        {featureNav.map((item) => (
          <DropdownMenuItem key={item.to} asChild className="items-start gap-3 rounded-md p-2.5">
            <Link to={item.to}>
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary ring-1 ring-primary/15">
                <item.icon aria-hidden className="size-4 text-primary" />
              </span>
              <span className="grid gap-0.5">
                <span className="text-sm font-medium">{item.label}</span>
                <span className="text-xs text-muted-foreground">{item.hint}</span>
              </span>
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="rounded-md px-2.5 py-2 text-sm">
          <Link to="/features">
            All features <ArrowRight aria-hidden className="ml-auto" />
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MobileMenu() {
  const cta = useSignupCta();
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu">
          <Menu />
        </Button>
      </SheetTrigger>
      {/* Bottom sheet, like the app's mobile navigation: links sit within thumb reach. */}
      <SheetContent
        side="bottom"
        showCloseButton={false}
        className="max-h-[85dvh] gap-0 rounded-t-2xl p-0 pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] sm:mx-auto sm:max-w-lg sm:border-x"
      >
        <div aria-hidden className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-foreground/20" />
        <SheetHeader className="flex-row items-center justify-between gap-2 px-4 pt-2 pb-2">
          <SheetTitle>
            <BrandLockup />
          </SheetTitle>
          <SheetDescription className="sr-only">Site navigation</SheetDescription>
          <SheetClose asChild>
            <Button type="button" variant="ghost" size="icon" aria-label="Close menu" className="-mr-2">
              <X />
            </Button>
          </SheetClose>
        </SheetHeader>
        <nav aria-label="Mobile" className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pb-4 text-base">
          <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">Features</p>
          {featureNav.map((item) => (
            <SheetClose asChild key={item.to}>
              <Link to={item.to} className="flex items-center gap-3 rounded-md px-2 py-2.5 text-sm hover:bg-accent">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 ring-1 ring-primary/15">
                  <item.icon aria-hidden className="size-4 text-primary" />
                </span>
                <span className="grid gap-0.5">
                  <span className="font-medium">{item.label}</span>
                  <span className="text-xs text-muted-foreground">{item.hint}</span>
                </span>
              </Link>
            </SheetClose>
          ))}
          <SheetClose asChild>
            <Link
              to="/features"
              className="flex items-center gap-1 rounded-md px-2 py-2.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              All features <ArrowRight aria-hidden className="size-4" />
            </Link>
          </SheetClose>
          <p className="mt-3 px-2 pb-1 text-xs font-medium text-muted-foreground">Company</p>
          <div className="grid grid-cols-2 gap-1">
            {primaryNav.map((item) => (
              <SheetClose asChild key={item.to}>
                <Link to={item.to} className="rounded-md px-2 py-2.5 text-sm hover:bg-accent">
                  {item.label}
                </Link>
              </SheetClose>
            ))}
          </div>
        </nav>
        <div className="grid grid-cols-2 gap-2 border-t px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <SheetClose asChild>
            <Button asChild variant="outline" className="col-span-2">
              <Link to="/demo">Try the live demo</Link>
            </Button>
          </SheetClose>
          <SheetClose asChild>
            <Button asChild variant="outline">
              <Link to="/sign-in">Sign in</Link>
            </Button>
          </SheetClose>
          <SheetClose asChild>
            <Button asChild>
              <Link to={cta.to}>{cta.label}</Link>
            </Button>
          </SheetClose>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function MarketingFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="px-3 pb-3 sm:px-4 sm:pb-4">
      <div className="mx-auto max-w-6xl rounded-2xl border bg-muted/30">
        <div className="grid gap-10 px-6 py-12 sm:px-8 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <BrandLockup />
            <p className="mt-4 font-mono text-xs tracking-[0.16em] text-primary uppercase">{TAGLINE}</p>
            <p className="mt-3 max-w-xs text-sm leading-6 text-muted-foreground">
              A platform for IT teams that starts with asset and inventory management. Every company runs on its own branded
              subdomain.
            </p>
          </div>
          <FooterColumn title="Product">
            <FooterLink to="/features">All features</FooterLink>
            <FooterLink to="/doc">Docs: how to use Nidus</FooterLink>
            {featureNav.map((item) => (
              <FooterLink key={item.to} to={item.to}>
                {item.label}
              </FooterLink>
            ))}
          </FooterColumn>
          <FooterColumn title="Company">
            <FooterLink to="/about">About</FooterLink>
            <FooterLink to="/security">Security</FooterLink>
            <FooterLink to="/pricing">Pricing</FooterLink>
            <FooterLink to="/contact">Contact</FooterLink>
            <FooterLink to="/help">Support</FooterLink>
          </FooterColumn>
          <FooterColumn title="Sign in">
            <li>
              <Link to="/sign-in" className="hover:text-foreground">
                Company sign-in
              </Link>
            </li>
            <li>
              <Link to="/platform/sign-in" rel="nofollow" className="hover:text-foreground">
                Platform console
              </Link>
            </li>
          </FooterColumn>
        </div>
        <div className="flex flex-col gap-2 border-t px-6 py-5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <p>© {year} Nidus. All rights reserved.</p>
            <nav aria-label="Legal" className="flex flex-wrap gap-x-5 gap-y-2">
              <Link to="/privacy" className="hover:text-foreground">
                Privacy
              </Link>
              <Link to="/terms" className="hover:text-foreground">
                Terms
              </Link>
              <Link to="/help" className="hover:text-foreground">
                Support
              </Link>
            </nav>
          </div>
          <p>Marketing pages use the Nidus brand. Each company subdomain uses that company’s own branding.</p>
        </div>
      </div>
    </footer>
  );
}

function FooterColumn({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h2 className="text-sm font-semibold">{title}</h2>
      <ul className="mt-4 flex flex-col gap-2.5 text-sm text-muted-foreground">{children}</ul>
    </div>
  );
}

function FooterLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <li>
      <Link to={to} className="hover:text-foreground">
        {children}
      </Link>
    </li>
  );
}

export function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative isolate flex min-h-screen flex-col bg-background text-foreground">
      <div aria-hidden className="mk-backdrop pointer-events-none absolute inset-x-0 top-0 -z-10 h-[56rem]" />
      <div aria-hidden className="mk-grid pointer-events-none absolute inset-x-0 top-0 -z-10 h-[40rem]" />
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:shadow"
      >
        Skip to content
      </a>
      <MarketingHeader />
      <main id="content" className="flex-1">
        {children}
      </main>
      <MarketingFooter />
    </div>
  );
}
