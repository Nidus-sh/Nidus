import { Link } from "@tanstack/react-router";
import { Menu } from "lucide-react";
import { ThemeToggle } from "~/components/theme-toggle";
import { Button } from "~/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "~/components/ui/sheet";

const sections = [
  { href: "/#product", label: "Product" },
  { href: "/#how", label: "How it works" },
  { href: "/#security", label: "Security" },
  { href: "/#faq", label: "FAQ" },
];

export function MarketingHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Link to="/" className="font-mono text-xs tracking-[0.22em] text-primary uppercase">
          ITAM
        </Link>
        <nav aria-label="Page sections" className="ml-4 hidden items-center gap-5 text-sm text-muted-foreground md:flex">
          {sections.map((section) => (
            <a key={section.href} href={section.href} className="hover:text-foreground focus-visible:text-foreground focus-visible:outline-none">
              {section.label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <Button asChild variant="ghost" className="hidden sm:inline-flex">
            <Link to="/sign-in" search={{ company: "" }}>
              Find your company
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link to="/start">Start a company</Link>
          </Button>
          <Sheet>
            <SheetTrigger asChild>
              <Button type="button" variant="outline" size="icon" className="md:hidden" aria-label="Open menu">
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="right">
              <SheetHeader>
                <SheetTitle className="font-mono text-xs tracking-[0.18em] uppercase">ITAM</SheetTitle>
              </SheetHeader>
              <nav aria-label="Page sections" className="flex flex-col gap-3 px-4 text-sm">
                {sections.map((section) => (
                  <a key={section.href} href={section.href} className="py-1">
                    {section.label}
                  </a>
                ))}
                <Link to="/sign-in" search={{ company: "" }} className="py-1">
                  Find your company
                </Link>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="border-t">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <p className="font-mono text-xs tracking-[0.22em] text-primary uppercase">ITAM</p>
          <p className="mt-3 max-w-sm text-sm leading-6 text-muted-foreground">
            IT asset operations for tagged devices and quantity stock. One deployment, a separate company on each subdomain.
          </p>
        </div>
        <div>
          <p className="text-sm font-medium">Product</p>
          <ul className="mt-3 flex flex-col gap-2 text-sm text-muted-foreground">
            <li><a href="/#product">What it does</a></li>
            <li><a href="/#security">Security and isolation</a></li>
            <li><Link to="/start">Start a company</Link></li>
            <li><Link to="/sign-in" search={{ company: "" }}>Company sign-in</Link></li>
          </ul>
        </div>
        <div>
          <p className="text-sm font-medium">Operators</p>
          <ul className="mt-3 flex flex-col gap-2 text-sm text-muted-foreground">
            <li><Link to="/platform/sign-in">Platform console</Link></li>
          </ul>
          <p className="mt-4 text-xs leading-5 text-muted-foreground">
            Marketing uses the ITAM brand. A company subdomain uses that company’s colors.
          </p>
        </div>
      </div>
    </footer>
  );
}
