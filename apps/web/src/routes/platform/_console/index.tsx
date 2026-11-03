import { api } from "@itam/convex/api";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { formatWhen, StageBadge } from "~/components/operator/format";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Skeleton } from "~/components/ui/skeleton";

export const Route = createFileRoute("/platform/_console/")({
  component: OverviewPage,
});

function OverviewPage() {
  const overview = useQuery(api.platformConsole.overview, {});

  if (overview === undefined) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-40" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-24" />
          ))}
        </div>
      </div>
    );
  }

  const { counts } = overview;
  const chartEmpty = overview.signupsByDay.every((day) => day.count === 0);
  const max = Math.max(1, ...overview.signupsByDay.map((day) => day.count));
  const chartLabel = overview.signupsByDay.map((day) => `${day.day} ${day.count}`).join(", ");

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Customer companies only. The localhost preview is not counted as a tenant.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <CountCard label="Active" value={counts.active} note={counts.companiesCapped ? "Company scan reached its cap." : "Signed-in companies"} />
        <CountCard label="Suspended" value={counts.suspended} note="Sign-in is closed" />
        <CountCard label="Pending" value={counts.pending} note="Active, waiting for a first user" />
        <CountCard label="Archived" value={counts.archived} note="Hidden, data kept" />
        <CountCard
          label="Users"
          value={counts.users}
          note={counts.usersCapped ? "User scan reached its cap." : "Not archived"}
        />
        <CountCard
          label="Assets"
          value={counts.assets}
          note={counts.assetsCapped ? "Asset scan reached its cap." : "Not archived"}
        />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Signups, last 7 days</CardTitle>
          <CardDescription>UTC days. Each bar is a customer company created that day.</CardDescription>
        </CardHeader>
        <CardContent>
          {chartEmpty ? (
            <p className="text-sm text-muted-foreground">No company signups in the last 7 days.</p>
          ) : (
            <div className="flex h-40 items-end gap-2" role="img" aria-label={`Signups by day: ${chartLabel}`}>
              {overview.signupsByDay.map((day) => (
                <div key={day.day} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
                  <div className="flex h-28 w-8 items-end">
                    <div
                      className="w-full rounded-sm bg-primary"
                      style={{ height: `${Math.max(day.count === 0 ? 0 : 8, (day.count / max) * 100)}%` }}
                    />
                  </div>
                  <span className="text-center font-mono text-[10px] text-muted-foreground">{day.day.slice(5)}</span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Recent signups</h2>
          {overview.recentSignups.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>No companies yet</EmptyTitle>
                <EmptyDescription>Provision a tenant or open public signup.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="divide-y rounded-lg border">
              {overview.recentSignups.map((company) => (
                <li key={company.slug} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <Link to="/platform/tenants/$slug" params={{ slug: company.slug }} className="font-medium underline-offset-4 hover:underline">
                      {company.name}
                    </Link>
                    <p className="font-mono text-xs text-muted-foreground">{company.slug}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <StageBadge stage={company.stage} />
                    <span className="text-xs text-muted-foreground">{formatWhen(company.createdAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Recent operator events</h2>
            <Link to="/platform/audit" className="text-sm underline">
              Full log
            </Link>
          </div>
          {overview.recentAudits.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>No operator events yet</EmptyTitle>
                <EmptyDescription>Suspend, invite, and tenet changes show up here.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="divide-y rounded-lg border">
              {overview.recentAudits.map((event) => (
                <li key={event.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <p className="font-mono text-xs">{event.action}</p>
                    <p className="text-sm text-muted-foreground">{event.actor}</p>
                  </div>
                  <span className="text-xs text-muted-foreground">{formatWhen(event.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function CountCard({ label, value, note }: { label: string; value: number; note: string }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-3xl tabular-nums">{value}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-xs text-muted-foreground">{note}</p>
      </CardContent>
    </Card>
  );
}
