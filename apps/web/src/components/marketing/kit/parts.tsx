import type React from "react";
import type { ReactNode } from "react";
import { Arrow, Raw, useMainAction } from "~/components/marketing/kit/shell";
import type { Faq } from "~/components/marketing/kit/content";
import { isScreen } from "~/components/marketing/kit/pieces";

/* Sections the inner marketing pages share, built from the kit's classes (references/sections-library.md). */

type Css = React.CSSProperties & Record<`--${string}`, string | number>;

function HeroButtons({ secondary }: { secondary?: { href: string; label: string } }) {
  const action = useMainAction();
  return (
    <div className="btn-row">
      <a className="btn btn--primary" href={action.href}>
        {action.label}
        <Arrow />
      </a>
      {secondary ? (
        <a className="btn btn--secondary" href={secondary.href}>
          {secondary.label}
        </a>
      ) : null}
    </div>
  );
}

/** hero-split: the words on five columns, the app piece on a light stage from the split line. */
export function HeroSplit(props: {
  kicker?: string;
  title: string;
  lead: string;
  secondary?: { href: string; label: string };
  visual: string;
  label: string;
}) {
  return (
    <section className="hero hero--split" data-enter aria-labelledby="hero-h">
      <div className="wrap">
        <div className="hero-text grid hero__grid">
          <div className="hero__text span-5">
            {props.kicker ? (
              <p className="hero__kicker">
                <span className="dot" aria-hidden="true" />
                {props.kicker}
              </p>
            ) : null}
            <h1 id="hero-h">{props.title}</h1>
            <p className="hero__lead">{props.lead}</p>
            <HeroButtons secondary={props.secondary} />
          </div>
          {isScreen(props.visual) ? (
            <div className="hero__media nx-stage nx-stage--shot span-6 start-7" role="img" aria-label={props.label}>
              <Raw className="stage nx-shot-stage" html={props.visual} />
            </div>
          ) : (
            <Raw className="hero__media nx-stage span-6 start-7" role="img" aria-label={props.label} html={props.visual} />
          )}
        </div>
      </div>
    </section>
  );
}

/** hero-collage: the words, then a window cut by its frame with one result card over it. */
export function HeroCollage(props: {
  title: string;
  lead: string;
  proof?: string;
  secondary?: { href: string; label: string };
  main: string;
  note: string;
  label: string;
}) {
  return (
    <section className="hero hero--collage" data-enter aria-labelledby="hero-h">
      <div className="wrap">
        <div className="hero-text grid hero__grid">
          <div className="hero__text span-5">
            <h1 id="hero-h">{props.title}</h1>
            <p className="hero__lead">{props.lead}</p>
            <HeroButtons secondary={props.secondary} />
            {props.proof ? <p className="hero__proof">{props.proof}</p> : null}
          </div>
          <div className="hero__art span-6 start-7" role="img" aria-label={props.label}>
            <Raw className="ly-piece ly-piece--main" aria-hidden="true" html={props.main} />
            <Raw className="ly-piece ly-piece--note" aria-hidden="true" html={props.note} />
          </div>
        </div>
      </div>
    </section>
  );
}

/** hero-triptych: the h1 on three columns, three real pieces of the app laid side by side (one tall on
    the left, two stacked on the right, none covering another), one large button. */
export function HeroTriptych(props: { title: string; lead: string; pieces: [string, string, string]; label: string }) {
  const action = useMainAction();
  const [tall, top, bottom] = props.pieces;
  return (
    <section className="hero hero--triptych" data-enter aria-labelledby="hero-h">
      <div className="wrap">
        <div className="hero-text grid hero__grid">
          <div className="span-3">
            <h1 id="hero-h">{props.title}</h1>
            <p className="hero__lead">{props.lead}</p>
          </div>
          <div className="nx-trio span-6 start-4" role="img" aria-label={props.label}>
            <Raw className="nx-trio__tall" html={tall} />
            <Raw className="nx-trio__top" html={top} />
            <Raw className="nx-trio__bottom" html={bottom} />
          </div>
          <div className="span-3 start-10 hero__cta">
            <a className="btn btn--primary" href={action.href}>
              {action.label}
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

/** hero-centred: pill, centred h1, two buttons, then one app window rising from a light frame. */
export function HeroCentred(props: {
  pill?: { href: string; text: string; more: string };
  title: string;
  lead: string;
  secondary?: { href: string; label: string };
  window: string;
  label: string;
  /** the window is already a positioned piece (the dashboard) */
  bare?: boolean;
}) {
  const html = props.bare ? props.window : `<div class="ly-piece nx-centre-piece" aria-hidden="true">${props.window}</div>`;
  return (
    <section className="hero hero--centred" data-enter aria-labelledby="hero-h">
      <div className="wrap">
        <div className="hero-text">
          <div className="hero__c">
            {props.pill ? (
              <a className="pill" href={props.pill.href}>
                <span>{props.pill.text}</span>
                <span className="muted">{props.pill.more}</span>
              </a>
            ) : null}
            <h1 id="hero-h">{props.title}</h1>
            <p className="hero__lead">{props.lead}</p>
            <HeroButtons secondary={props.secondary} />
          </div>
          <Raw className="hero__window" role="img" aria-label={props.label} html={html} />
        </div>
      </div>
    </section>
  );
}

type Row = { name: string; value: string };

/** A frame's picture: a full app screen at its real width cut by the frame, or one component whole. */
function FrameVisual({ html, small }: { html: string; small?: boolean }) {
  if (isScreen(html)) return <Raw className="stage nx-shot-stage" html={html} />;
  return <Raw className={small ? "nx-fit nx-fit--sm" : "nx-fit"} aria-hidden="true" html={html} />;
}

/** split-text-left: the h2, a lead, up to three ruled facts and one link; the app piece on a light frame. */
export function SplitSection(props: {
  id: string;
  title: ReactNode;
  lead: string;
  rows?: Row[];
  link?: { href: string; label: string };
  visual: string;
  visualSize?: "sm";
  surface?: boolean;
  label: string;
}) {
  return (
    <section className={`section${props.surface ? " ground-surface" : ""}`} id={props.id} aria-labelledby={`${props.id}-h`}>
      <div className="wrap">
        <div className="grid">
          <div className="span-5">
            <h2 id={`${props.id}-h`}>{props.title}</h2>
            <p className="t-lead">{props.lead}</p>
            {props.rows ? (
              <ul className="rows">
                {props.rows.map((row) => (
                  <li key={row.name}>
                    <span className="rows__name">{row.name}</span>
                    <span className="rows__value">{row.value}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {props.link ? (
              <a className="link" href={props.link.href}>
                {props.link.label}
              </a>
            ) : null}
          </div>
          <div className="frame frame--split nx-frame span-6 start-7" role="img" aria-label={props.label}>
            <FrameVisual html={props.visual} small={props.visualSize === "sm"} />
          </div>
        </div>
      </div>
    </section>
  );
}

export type OpenCard = { title: string; body: string; visual: string; href?: string };

/** features-2x2 or three-up open cards: the words on the ground, a panel with the app piece under them. */
export function CardsSection(props: { id: string; title: ReactNode; cards: OpenCard[]; surface?: boolean }) {
  const span = props.cards.length === 3 ? "span-4" : "span-6";
  const two = props.cards.length === 4;
  const card = (item: OpenCard) => {
    const inner = (
      <>
        <h3>{item.title}</h3>
        <p>{item.body}</p>
        <div className="panel">
          <div className="stage stage--fade-b">
            <Raw className="at-rise fit" style={{ "--fit-max": "420px", "--ax": "max(24px, 50% - 210px)", "--ay": "40px", "--ay-sm": "24px" } as Css} html={item.visual} />
          </div>
        </div>
      </>
    );
    return item.href ? (
      <a key={item.title} className={`card card--row card--open ${span}`} href={item.href}>
        {inner}
      </a>
    ) : (
      <article key={item.title} className={`card card--row card--open m-nolift ${span}`}>
        {inner}
      </article>
    );
  };
  return (
    <section
      className={`section nx-cards${two ? " g2" : ""}${props.surface ? " ground-surface" : ""}`}
      id={props.id}
      aria-labelledby={`${props.id}-h`}
    >
      <div className="wrap">
        {two ? (
          <>
            <div className="group">
              <div className="section-head">
                <h2 id={`${props.id}-h`}>{props.title}</h2>
              </div>
              <div className="grid">{props.cards.slice(0, 2).map(card)}</div>
            </div>
            <div className="grid">{props.cards.slice(2).map(card)}</div>
          </>
        ) : (
          <>
            <div className="section-head">
              <h2 id={`${props.id}-h`}>{props.title}</h2>
            </div>
            <div className="grid">{props.cards.map(card)}</div>
          </>
        )}
      </div>
    </section>
  );
}

/** A list of short named items beside one app piece: the "what is in it" section of a feature page. */
export function ListSection(props: { id: string; title: ReactNode; lead?: string; items: Row[]; visual: string; label: string; surface?: boolean }) {
  return (
    <section className={`section${props.surface ? " ground-surface" : ""}`} id={props.id} aria-labelledby={`${props.id}-h`}>
      <div className="wrap">
        <div className="grid grid--top">
          <div className="span-6">
            <h2 id={`${props.id}-h`}>{props.title}</h2>
            {props.lead ? <p className="t-lead">{props.lead}</p> : null}
            <ul className="rows nx-items">
              {props.items.map((item) => (
                <li key={item.name}>
                  <span className="rows__name">{item.name}</span>
                  <p>{item.value}</p>
                </li>
              ))}
            </ul>
          </div>
          <div className="frame frame--split nx-frame span-6 start-7" role="img" aria-label={props.label}>
            <FrameVisual html={props.visual} />
          </div>
        </div>
      </div>
    </section>
  );
}

/** faq: every answer open, the page's split; real icons on the left. */
export function FaqSection({ id = "faq", title, lead, items, icons }: { id?: string; title: string; lead: string; items: Faq[]; icons?: string[] }) {
  return (
    <section className="section" id={id} aria-labelledby={`${id}-h`}>
      <div className="wrap">
        <div className="grid grid--top">
          <div className="span-5">
            <h2 id={`${id}-h`}>{title}</h2>
            <p className="t-lead">{lead}</p>
            <a className="link" href="/contact">
              Ask us something else
            </a>
            {icons?.length ? (
              <ul className="nx-icons" aria-label="Tools Nidus works with">
                {icons.map((icon) => (
                  <li key={icon}>
                    <img className="ic ic-40" src={`/kit/icons/${icon}.svg`} alt={ICON_NAMES[icon] ?? icon} width={40} height={40} />
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className="faq span-6 start-7">
            {items.map((item) => (
              <div className="faq__item" key={item.q}>
                <h3>{item.q}</h3>
                <p>{item.a}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

const ICON_NAMES: Record<string, string> = {
  "microsoft-icon": "Microsoft Intune and Entra",
  teams: "Microsoft Teams",
  datto: "Datto RMM",
  "google-icon": "Google",
  xlsx: "Excel",
  pdf2: "PDF",
  apple: "iPhone, iPad and Mac",
};

const FEATURE_LINKS = [
  { href: "/features/asset-inventory", title: "Asset and stock tracking", body: "Devices with tags, spares with balances, one movement ledger." },
  { href: "/features/mobile-scanning", title: "Scanning and labels", body: "A phone camera that reads nine barcode formats, and DYMO QR labels." },
  { href: "/features/custody-audit", title: "Custody and audit", body: "Signed handoffs and a history with a before and after for each change." },
  { href: "/features/reports-alerts", title: "Reports and alerts", body: "Six report families, a CSV export center and an alert inbox." },
];

/** The other feature pages, as linked cards, merged at the foot of a page's last feature section. */
export function MoreFeatures({ current }: { current: string }) {
  return (
    <div className="grid nx-more">
      {FEATURE_LINKS.filter((item) => item.href !== current).map((item) => (
        <a key={item.href} className="card span-4" href={item.href}>
          <h3>{item.title}</h3>
          <p>{item.body}</p>
        </a>
      ))}
    </div>
  );
}

export { FEATURE_LINKS };
