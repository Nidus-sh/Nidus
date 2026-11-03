import { Link, useRouteContext } from "@tanstack/react-router";
import type { HostResolution } from "@itam/shared";
import { MarketingLayout } from "~/components/marketing/site-header";
import { Button } from "~/components/ui/button";
import { MARKETING_PAGES } from "~/lib/seo";

export function NotFound() {
  const context = useRouteContext({ strict: false }) as { hostResolution?: HostResolution };
  const kind = context.hostResolution?.kind;
  if (kind === "apex" || kind === undefined) {
    return <MarketingNotFound />;
  }
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 p-6">
      <p className="font-mono text-xs tracking-wide text-muted-foreground uppercase">
        404
      </p>
      <h1 className="text-2xl font-semibold tracking-tight">That page is not in Nidus</h1>
      <p className="text-sm text-muted-foreground">
        The address does not match a dashboard, asset, or administration route.
      </p>
      <Button asChild className="w-fit">
        <Link to={kind === "platform" ? "/platform" : "/dashboard"}>
          {kind === "platform" ? "Go to the console" : "Go to the dashboard"}
        </Link>
      </Button>
    </main>
  );
}

function MarketingNotFound() {
  const links = MARKETING_PAGES.filter((page) => page.path !== "/");
  return (
    <MarketingLayout>
      <section className="mk-hero relative overflow-hidden">
        <div className="mk-grid pointer-events-none absolute inset-0" aria-hidden />
        <div className="relative mx-auto max-w-3xl px-4 py-24 text-center sm:px-6 lg:py-32">
          <p className="font-mono text-sm font-medium tracking-[0.2em] text-primary">404</p>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight text-balance sm:text-5xl">This page is not on the shelf</h1>
          <p className="mx-auto mt-4 max-w-xl text-lg text-muted-foreground">
            The address you followed does not exist. It may have moved, or the link may be mistyped.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link to="/">Back to home</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link to="/contact">Get in touch</Link>
            </Button>
          </div>
          <nav aria-label="Site pages" className="mt-12">
            <ul className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm">
              {links.map((page) => (
                <li key={page.path}>
                  <Link to={page.path} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                    {page.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </section>
    </MarketingLayout>
  );
}
