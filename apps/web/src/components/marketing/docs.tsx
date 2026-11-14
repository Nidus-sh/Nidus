import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, BookOpen, ChevronDown, Info, Search } from "lucide-react";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";
import { DOC_GROUPS, docNeighbors, docPath, docsByGroup, DOC_PAGES, type DocBlock, type DocPage } from "~/lib/docs";
import { Breadcrumbs, CtaBand, Eyebrow } from "./sections";
import { MarketingLayout } from "./site-header";

/** Renders **bold**, `code`, and [links](/doc/…) inside guide text. */
function Rich({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g);
  return (
    <>
      {parts.map((part, index) => {
        if (part.startsWith("**") && part.endsWith("**")) {
          return (
            <strong key={index} className="font-medium text-foreground">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith("`") && part.endsWith("`")) {
          return (
            <code key={index} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] text-foreground">
              {part.slice(1, -1)}
            </code>
          );
        }
        const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
        if (link) {
          return (
            <Link key={index} to={link[2]} className="font-medium text-primary underline-offset-4 hover:underline">
              {link[1]}
            </Link>
          );
        }
        return <Fragment key={index}>{part}</Fragment>;
      })}
    </>
  );
}

function Block({ block }: { block: DocBlock }) {
  switch (block.kind) {
    case "p":
      return (
        <p className="leading-7 text-muted-foreground">
          <Rich text={block.text} />
        </p>
      );
    case "list":
      return (
        <ul className="grid list-disc gap-2 pl-5 leading-7 text-muted-foreground marker:text-primary/60">
          {block.items.map((item) => (
            <li key={item}>
              <Rich text={item} />
            </li>
          ))}
        </ul>
      );
    case "steps":
      return (
        <ol className="grid gap-3">
          {block.items.map((item, index) => (
            <li key={item} className="flex gap-3 leading-7 text-muted-foreground">
              <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 font-mono text-xs font-medium text-primary ring-1 ring-primary/20">
                {index + 1}
              </span>
              <span>
                <Rich text={item} />
              </span>
            </li>
          ))}
        </ol>
      );
    case "note":
      return (
        <div className="flex gap-3 rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm leading-6 text-muted-foreground">
          <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
          <p>
            <Rich text={block.text} />
          </p>
        </div>
      );
    case "table":
      return (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50">
              <tr>
                {block.head.map((cell) => (
                  <th key={cell} scope="col" className="px-4 py-2.5 font-medium">
                    {cell}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {block.rows.map((row) => (
                <tr key={row.join("|")}>
                  {row.map((cell, index) => (
                    <td key={index} className={cn("px-4 py-2.5 align-top text-muted-foreground", index === 0 && "font-medium text-foreground")}>
                      <Rich text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

function DocsNavList({ current }: { current?: string }) {
  return (
    <div className="grid gap-6">
      <Link
        to="/doc"
        activeOptions={{ exact: true }}
        className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-muted-foreground hover:bg-accent/60 hover:text-foreground data-[status=active]:text-foreground"
      >
        <BookOpen aria-hidden className="size-4 text-primary" />
        Docs home
      </Link>
      {docsByGroup().map((group) => (
        <div key={group.key}>
          <p className="px-2 font-mono text-[11px] font-medium tracking-[0.16em] text-muted-foreground uppercase">{group.label}</p>
          <ul className="mt-2 grid gap-0.5">
            {group.pages.map((page) => (
              <li key={page.slug}>
                <Link
                  to="/doc/$slug"
                  params={{ slug: page.slug }}
                  aria-current={page.slug === current ? "page" : undefined}
                  className={cn(
                    "block rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                    page.slug === current && "bg-primary/10 font-medium text-foreground hover:bg-primary/10",
                  )}
                >
                  {page.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Guide layout: the marketing frame, a sidebar of every page, and the content. */
function DocsLayout({ current, children }: { current?: string; children: ReactNode }) {
  return (
    <MarketingLayout>
      <div className="mx-auto grid max-w-6xl gap-8 px-4 pt-8 pb-16 sm:px-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-12 lg:pt-12">
        <aside className="hidden lg:block">
          <nav aria-label="Docs" className="sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto pb-6">
            <DocsNavList current={current} />
          </nav>
        </aside>
        <div className="min-w-0">
          <details className="group mb-6 rounded-lg border bg-card lg:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2">
                <BookOpen aria-hidden className="size-4 text-primary" />
                Browse the docs
              </span>
              <ChevronDown aria-hidden className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <nav aria-label="Docs" className="border-t px-2 py-4">
              <DocsNavList current={current} />
            </nav>
          </details>
          {children}
        </div>
      </div>
      <CtaBand
        title="Need a hand?"
        body="Ask your company's Nidus admin about roles and modules. For anything else, or to bring Nidus to your team, get in touch."
      />
    </MarketingLayout>
  );
}

function matches(page: DocPage, term: string) {
  const haystack = [
    page.title,
    page.summary,
    ...page.sections.flatMap((section) => [
      section.heading,
      ...section.blocks.flatMap((block) =>
        block.kind === "table" ? block.rows.flat() : block.kind === "p" || block.kind === "note" ? [block.text] : block.items,
      ),
    ]),
  ]
    .join(" ")
    .toLowerCase();
  return term
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

export function DocsIndexPage() {
  const [term, setTerm] = useState("");
  const results = useMemo(() => (term.trim() ? DOC_PAGES.filter((page) => matches(page, term)) : null), [term]);
  return (
    <DocsLayout>
      <Breadcrumbs path="/doc" />
      <Eyebrow className="mt-8">Docs</Eyebrow>
      <h1 className="mt-4 text-4xl font-semibold tracking-tight text-balance sm:text-5xl">How to use Nidus</h1>
      <p className="mt-5 max-w-2xl text-lg leading-8 text-muted-foreground">
        A practical guide to every part of the app, from your first sign-in to scanning labels, handing out devices, and running
        reports. Start with <Rich text="[Getting started](/doc/getting-started)" />, or search below.
      </p>
      <div className="relative mt-8 max-w-xl">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder="Search the docs, for example “labels” or “receipt”"
          aria-label="Search the docs"
          className="h-11 pl-9"
        />
      </div>

      {results ? (
        <div className="mt-10">
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {results.length === 0 ? "No pages match. Try another word." : `${results.length} ${results.length === 1 ? "page" : "pages"}`}
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {results.map((page) => (
              <DocCard key={page.slug} page={page} />
            ))}
          </div>
        </div>
      ) : (
        <div className="mt-12 grid gap-12">
          {docsByGroup().map((group) => (
            <section key={group.key} aria-labelledby={`group-${group.key}`}>
              <h2 id={`group-${group.key}`} className="text-xl font-semibold tracking-tight">
                {group.label}
              </h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {group.pages.map((page) => (
                  <DocCard key={page.slug} page={page} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </DocsLayout>
  );
}

function DocCard({ page }: { page: DocPage }) {
  return (
    <Link
      to="/doc/$slug"
      params={{ slug: page.slug }}
      className="group flex flex-col rounded-xl border bg-card p-5 transition-colors hover:border-primary/40 hover:bg-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-center justify-between gap-2 text-base font-semibold tracking-tight">
        {page.title}
        <ArrowRight aria-hidden className="size-4 text-primary transition-transform group-hover:translate-x-0.5" />
      </span>
      <span className="mt-2 text-sm leading-6 text-muted-foreground">{page.summary}</span>
    </Link>
  );
}

export function DocArticlePage({ page }: { page: DocPage }) {
  const { prev, next } = docNeighbors(page.slug);
  const group = DOC_GROUPS.find((item) => item.key === page.group);
  return (
    <DocsLayout current={page.slug}>
      <article>
        <Breadcrumbs path={docPath(page.slug)} />
        {group ? <Eyebrow className="mt-8">{group.label}</Eyebrow> : null}
        <h1 className="mt-4 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{page.title}</h1>
        <p className="mt-4 max-w-2xl text-lg leading-8 text-muted-foreground">{page.summary}</p>

        {page.sections.length > 1 ? (
          <nav aria-label="On this page" className="mt-8 rounded-lg border bg-muted/30 px-4 py-3">
            <p className="text-xs font-medium text-muted-foreground">On this page</p>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
              {page.sections.map((section) => (
                <li key={section.id}>
                  <a href={`#${section.id}`} className="text-primary underline-offset-4 hover:underline">
                    {section.heading}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}

        <div className="mt-10 grid max-w-3xl gap-12">
          {page.sections.map((section) => (
            <section key={section.id} id={section.id} className="scroll-mt-24">
              <h2 className="text-2xl font-semibold tracking-tight">
                <a href={`#${section.id}`} className="hover:text-primary">
                  {section.heading}
                </a>
              </h2>
              <div className="mt-4 grid gap-4">
                {section.blocks.map((block, index) => (
                  <Block key={index} block={block} />
                ))}
              </div>
            </section>
          ))}
        </div>

        <nav aria-label="More docs" className="mt-16 grid max-w-3xl gap-3 border-t pt-8 sm:grid-cols-2">
          {prev ? (
            <Link
              to="/doc/$slug"
              params={{ slug: prev.slug }}
              className="flex flex-col rounded-lg border p-4 hover:border-primary/40 hover:bg-accent/30"
            >
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <ArrowLeft aria-hidden className="size-3.5" /> Previous
              </span>
              <span className="mt-1 font-medium">{prev.title}</span>
            </Link>
          ) : (
            <span />
          )}
          {next ? (
            <Link
              to="/doc/$slug"
              params={{ slug: next.slug }}
              className="flex flex-col rounded-lg border p-4 text-right hover:border-primary/40 hover:bg-accent/30"
            >
              <span className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
                Next <ArrowRight aria-hidden className="size-3.5" />
              </span>
              <span className="mt-1 font-medium">{next.title}</span>
            </Link>
          ) : null}
        </nav>
      </article>
    </DocsLayout>
  );
}
