import { api } from "@itam/convex/api";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { TAX_EXEMPT_LABELS } from "@itam/shared";
import { Building2, ChevronRight, FileWarning, Mail } from "lucide-react";
import { formatWhen, StageBadge } from "~/components/operator/format";
import { Page, PageHeader, Section, StatGrid, StatTile } from "~/components/page-kit";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";

export const Route = createFileRoute("/platform/_console/")({
  component: OverviewPage,
});

function OverviewPage() {
  const overview = useQuery(api.platformConsole.overview, {});

  const header = (
    <PageHeader
      title="Overview"
      description="Customer companies only. The localhost preview is not counted as a tenant."
      actions={
        <Button asChild variant="outline">
          <Link to="/platform/tenants">
            <Building2 />
            Tenants
          </Link>
        </Button>
      }
    />
  );

  if (overview === undefined) {
    return (
      <Page>
        {header}
        <StatGrid className="lg:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-[5.5rem] rounded-lg" />
          ))}
        </StatGrid>
        <Skeleton className="h-56 rounded-lg" />
      </Page>
    );
  }

  const { counts } = overview;
  const chartEmpty = overview.signupsByDay.every((day) => day.count === 0);
  const max = Math.max(1, ...overview.signupsByDay.map((day) => day.count));
  const chartLabel = overview.signupsByDay.map((day) => `${day.day} ${day.count}`).join(", ");
  const weekTotal = overview.signupsByDay.reduce((sum, day) => sum + day.count, 0);

  return (
    <Page>
      {header}
      <StatGrid className="lg:grid-cols-3 xl:grid-cols-6">
        <StatTile
          label="Active"
          value={counts.active}
          tone={counts.active > 0 ? "good" : undefined}
          hint={counts.companiesCapped ? "Company scan reached its cap" : "Signed-in companies"}
        />
        <StatTile
          label="Suspended"
          value={counts.suspended}
          tone={counts.suspended > 0 ? "bad" : undefined}
          hint="Sign-in is closed"
        />
        <StatTile
          label="Pending"
          value={counts.pending}
          tone={counts.pending > 0 ? "warn" : undefined}
          hint="Waiting for a first user"
        />
        <StatTile label="Archived" value={counts.archived} hint="Hidden, data kept" />
        <StatTile label="Users" value={counts.users} hint={counts.usersCapped ? "User scan reached its cap" : "Not archived"} />
        <StatTile label="Assets" value={counts.assets} hint={counts.assetsCapped ? "Asset scan reached its cap" : "Not archived"} />
      </StatGrid>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Section title="Recent signups" actions={<SeeAll to="/platform/tenants" label="All tenants" />}>
            {overview.recentSignups.length === 0 ? (
              <EmptyBox title="No companies yet" body="Provision a tenant or open public signup." />
            ) : (
              <ul className="divide-y rounded-lg border">
                {overview.recentSignups.map((company) => (
                  <li key={company.slug}>
                    <Link
                      to="/platform/tenants/$slug"
                      params={{ slug: company.slug }}
                      className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none"
                    >
                      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold">
                        {company.name.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="grid min-w-0 flex-1 leading-tight">
                        <span className="truncate font-medium">{company.name}</span>
                        <span className="truncate font-mono text-xs text-muted-foreground">{company.slug}</span>
                      </span>
                      <span className="hidden text-xs text-muted-foreground sm:block">{formatWhen(company.createdAt)}</span>
                      <StageBadge stage={company.stage} />
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Recent operator events" actions={<SeeAll to="/platform/audit" label="Full log" />}>
            {overview.recentAudits.length === 0 ? (
              <EmptyBox title="No operator events yet" body="Suspend, invite, and tenet changes show up here." />
            ) : (
              <ul className="divide-y rounded-lg border">
                {overview.recentAudits.map((event) => (
                  <li key={event.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="size-2 shrink-0 rounded-full bg-primary/70" aria-hidden />
                    <span className="grid min-w-0 flex-1 leading-tight">
                      <span className="truncate font-mono text-xs">{event.action}</span>
                      <span className="truncate text-sm text-muted-foreground">{event.actor}</span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{formatWhen(event.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <aside className="flex flex-col gap-4">
          <EmailHealthCard />
          <TaxCertificatesCard />
          <div className="rounded-lg border bg-card p-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-medium">Signups, last 7 days</h2>
              <span className="text-xs text-muted-foreground">UTC</span>
            </div>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{weekTotal}</p>
            <p className="text-xs text-muted-foreground">Customer companies created</p>
            {chartEmpty ? (
              <p className="mt-4 text-sm text-muted-foreground">No company signups in the last 7 days.</p>
            ) : (
              <div className="mt-4 flex h-32 items-end gap-1.5" role="img" aria-label={`Signups by day: ${chartLabel}`}>
                {overview.signupsByDay.map((day) => (
                  <div key={day.day} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                    <span className="text-[10px] text-muted-foreground tabular-nums">{day.count || ""}</span>
                    <div className="flex h-20 w-full items-end">
                      <div
                        className="w-full rounded-sm bg-primary"
                        style={{ height: `${Math.max(day.count === 0 ? 0 : 8, (day.count / max) * 100)}%` }}
                      />
                    </div>
                    <span className="font-mono text-[10px] text-muted-foreground">{day.day.slice(5)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="rounded-lg border bg-card p-4">
            <h2 className="text-sm font-medium">Quick links</h2>
            <ul className="mt-2 grid text-sm">
              {[
                { to: "/platform/messages", label: "Contact messages" },
                { to: "/platform/demo-feedback", label: "Demo feedback" },
                { to: "/platform/operators", label: "Operators and passkeys" },
                { to: "/platform/settings", label: "Global tenets" },
              ].map((link) => (
                <li key={link.to}>
                  <Link
                    to={link.to}
                    className="-mx-2 flex items-center justify-between rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                  >
                    {link.label}
                    <ChevronRight className="size-4" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </Page>
  );
}

function EmailHealthCard() {
  const health = useQuery(api.platformConsole.emailHealth, {});
  if (health === undefined) {
    return <Skeleton className="h-32 rounded-lg" />;
  }
  const problem = !health.ready || health.failed > 0 || health.notConfigured > 0;
  const status = !health.configured ? "Not configured" : !health.ready ? "Dry run" : health.failed > 0 ? "Failures" : "Healthy";
  const tone = !health.configured || health.failed > 0 ? "text-destructive" : !health.ready ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400";
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <Mail className="size-4 text-muted-foreground" aria-hidden />
          Email, last 7 days
        </h2>
        <span className={`text-xs font-medium ${tone}`}>{status}</span>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div>
          <dt className="text-xs text-muted-foreground">Sent</dt>
          <dd className="text-lg font-semibold tabular-nums">{health.sent}{health.capped ? "+" : ""}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Failed</dt>
          <dd className={`text-lg font-semibold tabular-nums ${health.failed > 0 ? "text-destructive" : ""}`}>{health.failed}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Unsent</dt>
          <dd className="text-lg font-semibold tabular-nums">{health.notConfigured}</dd>
        </div>
      </dl>
      {!health.configured ? (
        <p className="mt-3 text-xs text-muted-foreground">
          Set <code className="font-mono">ITAM_EMAIL_API_KEY</code> and <code className="font-mono">ITAM_EMAIL_FROM</code> on this Convex
          deployment. Invites fall back to one-time codes until then.
        </p>
      ) : !health.ready ? (
        <p className="mt-3 text-xs text-muted-foreground">Notification dry run is on, so no email leaves this deployment.</p>
      ) : null}
      {health.recentFailures.length > 0 ? (
        <ul className="mt-3 grid gap-1.5 border-t pt-3">
          {health.recentFailures.map((row) => (
            <li key={row.id} className="flex items-baseline justify-between gap-2 text-xs">
              <span className="min-w-0 truncate">
                <span className="font-mono">{row.category}</span>
                <span className="text-muted-foreground"> · {row.reason}{row.companySlug ? ` · ${row.companySlug}` : ""}</span>
              </span>
              <span className="shrink-0 text-muted-foreground">{formatWhen(row.createdAt)}</span>
            </li>
          ))}
        </ul>
      ) : !problem && health.lastSentAt ? (
        <p className="mt-3 text-xs text-muted-foreground">Last delivered {formatWhen(health.lastSentAt)}.</p>
      ) : null}
    </div>
  );
}

function SeeAll({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="text-xs text-muted-foreground hover:text-foreground">
      {label}
    </Link>
  );
}

function EmptyBox({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-lg border border-dashed px-4 py-8 text-center">
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{body}</p>
    </div>
  );
}

/** Tax-exempt certificates that expire within 30 days (#98). At expiry the exemption ends and Stripe charges tax again. */
function TaxCertificatesCard() {
  const expiring = useQuery(api.billingTax.expiring, {});
  if (!expiring || expiring.length === 0) return null;
  return (
    <div className="rounded-lg border bg-card p-4">
      <h2 className="flex items-center gap-2 text-sm font-medium">
        <FileWarning className="size-4 text-amber-600 dark:text-amber-400" aria-hidden />
        Tax certificates expiring
      </h2>
      <p className="text-xs text-muted-foreground">Within 30 days. Ask for a new certificate before tax comes back.</p>
      <ul className="mt-2 grid text-sm">
        {expiring.map((row) => (
          <li key={row.slug}>
            <Link
              to="/platform/tenants/$slug"
              params={{ slug: row.slug }}
              className="-mx-2 flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-accent/50"
            >
              <span className="grid min-w-0 leading-tight">
                <span className="truncate font-medium">{row.name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {TAX_EXEMPT_LABELS[row.kind]} · {row.region} · {row.certificateNumber}
                </span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(row.expiresAt)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
