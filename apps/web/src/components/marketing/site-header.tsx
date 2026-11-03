import { Link } from "@tanstack/react-router";
import { Menu } from "lucide-react";
import type { ReactNode } from "react";
import { BrandLockup } from "~/components/brand-mark";
import { ThemeToggle } from "~/components/theme-toggle";
import { Button } from "~/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "~/components/ui/sheet";
import { TAGLINE } from "~/lib/seo";

type NavItem = { to: string; label: string };

const primaryNav: NavItem[] = [
  { to: "/features", label: "Features" },
  { to: "/security", label: "Security" },
  { to: "/pricing", label: "Pricing" },
  { to: "/about", label: "About" },
  { to: "/contact", label: "Contact" },
];

const featureNav: NavItem[] = [
  { to: "/features/asset-inventory", label: "Asset & inventory tracking" },
  { to: "/features/mobile-scanning", label: "Mobile scanning & labels" },
  { to: "/features/custody-audit", label: "Custody & audit" },
  { to: "/features/reports-alerts", label: "Reports & alerts" },
];

const navLinkClass =
  "rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[status=active]:text-foreground data-[status=active]:font-medium";

export function MarketingHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:px-6">
        <Link to="/" aria-label="Nidus home" className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <BrandLockup />
        </Link>
        <nav aria-label="Main" className="ml-6 hidden items-center lg:flex">
          {primaryNav.map((item) => (
            <Link key={item.to} to={item.to} className={navLinkClass} activeOptions={{ exact: item.to === "/" }}>
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <Button asChild variant="ghost" className="hidden sm:inline-flex">
            <Link to="/sign-in" search={{ company: "" }}>
              Sign in
            </Link>
          </Button>
          <Button asChild size="sm" className="hidden sm:inline-flex">
            <Link to="/contact">Request access</Link>
          </Button>
          <Sheet>
            <SheetTrigger asChild>
              <Button type="button" variant="outline" size="icon" className="lg:hidden" aria-label="Open menu">
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-[85vw] max-w-sm">
              <SheetHeader>
                <SheetTitle>
                  <BrandLockup />
                </SheetTitle>
              </SheetHeader>
              <nav aria-label="Mobile" className="flex flex-col gap-1 px-4 text-base">
                {primaryNav.map((item) => (
                  <SheetClose asChild key={item.to}>
                    <Link to={item.to} className="rounded-md px-2 py-2 hover:bg-accent">
                      {item.label}
                    </Link>
                  </SheetClose>
                ))}
                <p className="mt-4 px-2 font-mono text-[11px] tracking-[0.16em] text-muted-foreground uppercase">Features</p>
                {featureNav.map((item) => (
                  <SheetClose asChild key={item.to}>
                    <Link to={item.to} className="rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
                      {item.label}
                    </Link>
                  </SheetClose>
                ))}
                <div className="mt-6 flex flex-col gap-2">
                  <SheetClose asChild>
                    <Button asChild>
                      <Link to="/contact">Request access</Link>
                    </Button>
                  </SheetClose>
                  <SheetClose asChild>
                    <Button asChild variant="outline">
                      <Link to="/sign-in" search={{ company: "" }}>
                        Sign in to your company
                      </Link>
                    </Button>
                  </SheetClose>
                </div>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="border-t bg-muted/30">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <BrandLockup />
          <p className="mt-4 font-mono text-xs tracking-[0.16em] text-primary uppercase">{TAGLINE}</p>
          <p className="mt-3 max-w-xs text-sm leading-6 text-muted-foreground">
            A platform for IT teams that starts with asset and inventory management. Every company runs on its own branded subdomain.
          </p>
        </div>
        <FooterColumn title="Product">
          <FooterLink to="/features">All features</FooterLink>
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
        </FooterColumn>
        <FooterColumn title="Sign in">
          <li>
            <Link to="/sign-in" search={{ company: "" }} className="hover:text-foreground">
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
      <div className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>© {year} Nidus. All rights reserved.</p>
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
    <div className="flex min-h-screen flex-col bg-background text-foreground">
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
