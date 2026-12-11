import { useEffect, type ReactNode } from "react";
import type React from "react";
import { applyStoredTheme } from "~/components/theme-toggle";
import { KIT_HTML_ATTRS } from "~/lib/kit-head";
import { useSignupCta } from "~/lib/signup-cta";

/**
 * The marketing pages built on the design kit in `public/kit`. The kit is plain
 * HTML classes plus ES modules (system, motion, layout, diagrams) that read the
 * page once it is in the document, so links between these pages are plain
 * anchors: each page loads whole and the kit starts on it like a static page.
 */

const KIT_MODULES = ["/kit/system.js", "/kit/motion/motion.js", "/kit/layout/layout.js", "/kit/diagrams/mount.js"];

/*
 * The kit's modules are files in /public, loaded by the browser itself (an inline
 * module script) so the bundler leaves them alone. Each starts on its first
 * import; when a later page mounts without a reload, the loader calls init() again.
 */
const KIT_LOADER = `
// once per page: a second start on the same header (React runs effects twice in development)
// would add every listener twice, so the menu button would open and close on one tap
const header = document.querySelector("header.nav");
if (!header || window.__nidusKitHeader !== header) {
  const again = !!window.__nidusKit; window.__nidusKit = true; window.__nidusKitHeader = header;
  for (const src of ${JSON.stringify(KIT_MODULES)}) {
    try { const m = await import(src); if (again) m.default?.init?.(); }
    catch (e) { console.warn("kit: could not start", src, e); }
  }
}`;

function useKitRuntime() {
  useEffect(() => {
    const html = document.documentElement;
    // A visitor who arrives from the app by a client-side link gets the attributes here.
    for (const [name, value] of Object.entries(KIT_HTML_ATTRS)) html.setAttribute(name, value);
    html.classList.remove("dark");
    html.style.colorScheme = "light";
    const loader = document.createElement("script");
    loader.type = "module";
    loader.textContent = KIT_LOADER;
    document.body.append(loader);
    return () => {
      loader.remove();
      for (const name of Object.keys(KIT_HTML_ATTRS)) html.removeAttribute(name);
      html.classList.remove("m-enter", "m-enter-done", "mo-js", "mo-safe");
      html.style.colorScheme = "";
      // The kit is light only; leaving it by a client-side link puts the visitor's theme back.
      applyStoredTheme();
    };
  }, []);
}

/** Static markup written for the kit (UI fragments, diagrams). Never visitor content. */
export function Raw({ html, className, ...rest }: { html: string; className?: string } & Record<string, unknown>) {
  return <div className={className} {...rest} dangerouslySetInnerHTML={{ __html: html }} />;
}

function Logo() {
  return (
    <a className="nav__logo" href="/">
      <img className="nidus-mark" src="/favicon.svg" alt="" width={28} height={28} />
      Nidus
    </a>
  );
}

const Chev = () => (
  <svg className="chev" viewBox="0 0 12 12" aria-hidden="true">
    <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

type NavKey = "features" | "pricing" | "download" | "security" | "docs" | "about" | "contact" | null;

const navWords: { key: Exclude<NavKey, null | "features">; href: string; label: string }[] = [
  { key: "pricing", href: "/pricing", label: "Pricing" },
  { key: "download", href: "/download", label: "Download" },
  { key: "security", href: "/security", label: "Security" },
  { key: "docs", href: "/doc", label: "Docs" },
  { key: "about", href: "/about", label: "About" },
];

export function useMainAction() {
  const cta = useSignupCta();
  return { href: cta.to, label: cta.label, open: cta.open, hint: cta.hint };
}

/**
 * While signup is closed every main button goes to the access request on /contact, so pages that lead
 * with the Free plan say so next to the button. Renders nothing while signup is open.
 */
export function InviteNote({ className }: { className?: string }) {
  const action = useMainAction();
  if (action.open) return null;
  return (
    <p className={`nx-invite t-small muted${className ? ` ${className}` : ""}`}>
      Signup is by invitation for now. Request access and we reply within a working day.
    </p>
  );
}

function KitNav({ current }: { current: NavKey }) {
  const action = useMainAction();
  return (
    <header className="nav">
      <div className="wrap nav__bar">
        <a className="skip-link" href="#top">
          Skip to content
        </a>
        <Logo />
        <nav className="nav__links" aria-label="Main">
          <div className="nav__item">
            <a className="nav__link" href="/features" aria-current={current === "features" ? "page" : undefined}>
              Features <Chev />
            </a>
            <div className="nav__menu">
              <div className="wrap grid">
                <div className="menu-col span-3">
                  <p className="t-label">Track</p>
                  <a href="/features/asset-inventory">
                    Assets and stock<span>Devices, SKUs and one ledger</span>
                  </a>
                  <a href="/features/custody-audit">
                    Custody and audit<span>Signed handoffs, full history</span>
                  </a>
                </div>
                <div className="menu-col span-3">
                  <p className="t-label">Work</p>
                  <a href="/features/mobile-scanning">
                    Scanning and labels<span>Phone camera and DYMO</span>
                  </a>
                  <a href="/features/reports-alerts">
                    Reports and alerts<span>Exports and an alert inbox</span>
                  </a>
                </div>
                <a className="menu-card span-3 start-10" href="/features">
                  <div className="panel">
                    <div className="stage stage--fade-br">
                      <div className="at-corner" style={{ "--ax": "24px", "--ay": "24px" } as React.CSSProperties}>
                        <div className="nx-label nx-label--sm" aria-hidden="true">
                          <b>LAP-1042</b>
                          <span>MacBook Pro 14 · Inés Varga</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <span className="t-card">Every feature</span>
                  <span className="t-small muted">From discovery to month-end</span>
                </a>
              </div>
            </div>
          </div>
          {navWords.map((word) => (
            <div className="nav__item" key={word.key}>
              <a className="nav__link" href={word.href} aria-current={current === word.key ? "page" : undefined}>
                {word.label}
              </a>
            </div>
          ))}
        </nav>
        <div className="nav__actions">
          <a className="nav__link" href="/sign-in">
            Sign in
          </a>
          <a className="btn btn--primary" href={action.href}>
            {action.label}
          </a>
        </div>
        <button className="nav__toggle" type="button" aria-expanded="false" aria-label="Menu">
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            <path d="M2 5h14M2 13h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </header>
  );
}

/** The close (its heading, one line and the main action) and the footer (footer-dark) as the last section. */
function KitFooter({ title, line }: { title: string; line: string }) {
  const action = useMainAction();
  const year = new Date().getFullYear();
  return (
    <footer className="footer closing footer--dark ground-inverse" id="contact" aria-labelledby="close-h">
      <div className="wrap">
        <div className="closing__cta">
          <div className="section-head--split">
            <div>
              <h2 id="close-h">{title}</h2>
              <p className="t-lead">{line}</p>
              <InviteNote />
            </div>
            <a className="btn btn--primary" href={action.href}>
              {action.label}
            </a>
          </div>
        </div>
        <div className="closing__links">
          <div className="grid">
            <div className="span-4 stack-4">
              <Logo />
              <p className="footer__lede">Asset and inventory software, built by IT for IT.</p>
            </div>
            <div className="span-2 footer__col">
              <h3>Features</h3>
              <ul>
                <li><a href="/features/asset-inventory">Assets and stock</a></li>
                <li><a href="/features/mobile-scanning">Scanning</a></li>
                <li><a href="/features/custody-audit">Custody</a></li>
                <li><a href="/features/reports-alerts">Reports</a></li>
              </ul>
            </div>
            <div className="span-2 footer__col">
              <h3>Pricing</h3>
              <ul>
                <li><a href="/pricing">Plans</a></li>
                <li><a href="/demo">Live demo</a></li>
                <li><a href="/start">Free trial</a></li>
              </ul>
            </div>
            <div className="span-2 footer__col">
              <h3>Company</h3>
              <ul>
                <li><a href="/about">About</a></li>
                <li><a href="/security">Security</a></li>
                <li><a href="/contact">Contact</a></li>
              </ul>
            </div>
            <div className="span-2 footer__col">
              <h3>Help</h3>
              <ul>
                <li><a href="/download">Download apps</a></li>
                <li><a href="/doc">Docs</a></li>
                <li><a href="/help">Support</a></li>
                <li><a href="/sign-in">Sign in</a></li>
              </ul>
            </div>
          </div>
          <div className="footer__legal">
            <span>
              &copy; {year} Nidus &nbsp; <a href="/privacy">Privacy</a> &nbsp; <a href="/terms">Terms</a>
            </span>
            <div className="socials" />
            <span>Product names and logos are trademarks of their owners</span>
          </div>
        </div>
      </div>
    </footer>
  );
}

export function KitShell({
  current = null,
  close,
  children,
}: {
  current?: NavKey;
  close?: { title: string; line: string };
  children: ReactNode;
}) {
  useKitRuntime();
  return (
    <>
      <KitNav current={current} />
      <main id="top">{children}</main>
      <KitFooter title={(close ?? DEFAULT_CLOSE).title} line={(close ?? DEFAULT_CLOSE).line} />
    </>
  );
}

const DEFAULT_CLOSE = { title: "Track every device and spare in one place", line: "Start a trial, or walk through the live demo first." };

/**
 * A page whose body is the app's own components (Tailwind and shadcn: forms, docs, legal text)
 * inside the kit's nav and footer. `.nx-tw` hands typography and the shared token names back to
 * the app's stylesheet (nidus.css), so the body looks as it does in the app.
 */
export function KitAppPage({ current = null, close, children }: { current?: NavKey; close?: { title: string; line: string }; children: ReactNode }) {
  return (
    <KitShell current={current} close={close}>
      <div className="nx-tw">{children}</div>
    </KitShell>
  );
}
