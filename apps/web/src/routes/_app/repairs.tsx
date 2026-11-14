import { api } from "@itam/convex/api";
import { DISPOSAL_METHOD_LABELS, MAINTENANCE_KIND_LABELS, WIPE_METHOD_LABELS } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { PageSkeleton, TableSkeleton } from "~/components/loading";
import { Page, PageHeader, Section, StatGrid, StatTile, TableFrame, TableMessage, formatWhen } from "~/components/page-kit";
import { ModuleOff, formatDay } from "~/components/projects-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { useFeature } from "~/lib/features";

export const Route = createFileRoute("/_app/repairs")({
  head: () => ({ meta: [{ title: "Repairs and disposal · Nidus" }] }),
  component: RepairsPage,
});

function RepairsPage() {
  const on = useFeature("maintenance");
  if (on === undefined) return <PageSkeleton variant="list" label="Loading repairs…" />;
  if (!on) return <ModuleOff feature="maintenance" />;
  return <Overview />;
}

function Overview() {
  const data = useQuery(api.maintenance.overview, {});
  return (
    <Page>
      <PageHeader
        title="Repairs and disposal"
        description="Open repairs and services across your assets, and disposals with their data-wipe and e-waste evidence. Log new ones from an asset's Repairs tab."
      />
      {data ? (
        <StatGrid>
          <StatTile label="Open repairs" value={data.records.length} tone={data.records.length > 0 ? "warn" : undefined} />
          <StatTile label="Disposals" value={data.disposals.length} />
          <StatTile
            label="Wiped without a certificate"
            value={data.missingWipeEvidence}
            tone={data.missingWipeEvidence > 0 ? "bad" : undefined}
            hint="No certificate number or file"
          />
        </StatGrid>
      ) : null}
      <Section title="Open repairs and services">
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Asset</TableHead>
                <TableHead>What</TableHead>
                <TableHead className="hidden sm:table-cell">Vendor</TableHead>
                <TableHead className="hidden md:table-cell">Opened</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data === undefined ? (
                <TableSkeleton colSpan={4} label="Loading repairs…" />
              ) : data.records.length === 0 ? (
                <TableMessage colSpan={4}>Nothing is in repair.</TableMessage>
              ) : (
                data.records.map((record) => (
                  <TableRow key={record.id}>
                    <TableCell className="font-mono text-sm">
                      <Link to="/assets/$assetId" params={{ assetId: record.assetId }} className="text-primary hover:underline">
                        {record.assetTag}
                      </Link>
                    </TableCell>
                    <TableCell>
                      {record.title}
                      <div className="text-xs text-muted-foreground">{MAINTENANCE_KIND_LABELS[record.kind]}</div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">{record.vendor ?? "—"}</TableCell>
                    <TableCell className="hidden md:table-cell text-xs text-muted-foreground">{formatWhen(record.openedAt)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableFrame>
      </Section>
      <Section title="Disposals">
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Asset</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="hidden sm:table-cell">How</TableHead>
                <TableHead>Data wipe</TableHead>
                <TableHead className="hidden md:table-cell">Certificates</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data === undefined ? (
                <TableSkeleton colSpan={5} label="Loading disposals…" />
              ) : data.disposals.length === 0 ? (
                <TableMessage colSpan={5}>No disposals recorded.</TableMessage>
              ) : (
                data.disposals.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-mono text-sm">
                      <Link to="/assets/$assetId" params={{ assetId: row.assetId }} className="text-primary hover:underline">
                        {row.assetTag}
                      </Link>
                    </TableCell>
                    <TableCell className="text-sm">{formatDay(row.disposedDay)}</TableCell>
                    <TableCell className="hidden sm:table-cell text-sm">{DISPOSAL_METHOD_LABELS[row.method]}</TableCell>
                    <TableCell className="text-sm">{WIPE_METHOD_LABELS[row.wipeMethod]}</TableCell>
                    <TableCell className="hidden md:table-cell text-sm">
                      {[row.wipeCertificateRef, row.ewasteCertificateRef].filter(Boolean).join(" · ") || "—"}
                      {row.certificateUrl ? (
                        <>
                          {" · "}
                          <a href={row.certificateUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                            file
                          </a>
                        </>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableFrame>
      </Section>
    </Page>
  );
}
