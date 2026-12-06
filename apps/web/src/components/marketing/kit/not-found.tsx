import { useCspNonce } from "~/lib/csp-nonce";
import { useRouterState } from "@tanstack/react-router";
import { KitShell, Raw } from "~/components/marketing/kit/shell";
import { notFoundScan } from "~/components/marketing/kit/pieces";
import { KIT_CSS, KIT_FONTS, kitInitScript } from "~/lib/kit-head";

/*
 * The apex 404 on the design kit. A not-found has no route of its own, so no route
 * head brings the kit's stylesheets: the page renders them itself (after app.css, in
 * the order kitHead uses) and sets the kit's <html> attributes before its first paint.
 */

const PAGES = [
  { href: "/features", title: "Features", body: "Assets and stock, scanning, custody, reports and alerts." },
  { href: "/pricing", title: "Pricing", body: "Starter, Team and Business, and a 14-day free trial." },
  { href: "/doc", title: "Docs", body: "The user guide, from first sign-in to month-end." },
  { href: "/contact", title: "Contact", body: "Tell us which link sent you here and we will fix it." },
];

export function KitNotFound() {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const nonce = useCspNonce();
  return (
    <>
      <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: kitInitScript }} />
      <link rel="stylesheet" href={KIT_FONTS} />
      {KIT_CSS.map((href) => (
        <link key={href} rel="stylesheet" href={href} />
      ))}
      <KitShell close={{ title: "Track every device and spare in one place", line: "Start a trial, or walk through the live demo first." }}>
        <section className="hero hero--split nx-404" aria-labelledby="hero-h">
          <div className="wrap">
            <div className="hero-text grid hero__grid">
              <div className="hero__text span-5">
                <p className="hero__kicker">
                  <span className="dot" aria-hidden="true" />
                  404 · Page not found
                </p>
                <h1 id="hero-h">This page is not on the shelf</h1>
                <p className="hero__lead">The address does not match any page on nidus.sh. It may have moved, or the link may be mistyped.</p>
                <div className="btn-row">
                  <a className="btn btn--primary" href="/">
                    Back to home
                  </a>
                  <a className="btn btn--secondary" href="/doc">
                    Read the docs
                  </a>
                </div>
              </div>
              <div className="hero__media nx-stage span-6 start-7" role="img" aria-label="A scan of this address with no match">
                <Raw className="nx-404-piece" html={notFoundScan(path)} />
              </div>
            </div>
          </div>
        </section>
        <section className="section" id="pages" aria-labelledby="pages-h">
          <div className="wrap">
            <div className="section-head">
              <h2 id="pages-h">Pages that do exist</h2>
            </div>
            <div className="grid nx-more">
              {PAGES.map((page) => (
                <a key={page.href} className="card span-3" href={page.href}>
                  <h3>{page.title}</h3>
                  <p>{page.body}</p>
                </a>
              ))}
            </div>
          </div>
        </section>
      </KitShell>
    </>
  );
}
