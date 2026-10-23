import { api } from "@itam/convex/api";
import {
  ASSET_STATUSES,
  ASSET_STATUS_LABELS,
  REPORT_FAMILIES,
  REPORT_FAMILY_LABELS,
  readConvexError,
  type AssetStatus,
  type ReportFamily,
} from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";

export const Route = createFileRoute("/_app/reports")({
  component: ReportsPage,
});

function ReportsPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  const allowed = access?.permissions.includes("reports.read") ?? false;
  const [family, setFamily] = useState<ReportFamily>("assets");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [status, setStatus] = useState<AssetStatus | "">("");
  const [warrantyDays, setWarrantyDays] = useState("");
  const [name, setName] = useState("");
  const [exportJob, setExportJob] = useState<null | { format: "excel" | "pdf" }>(null);
  const warrantyWithinDays = warrantyWindow(warrantyDays);
  const filters = useMemo(
    () => ({
      includeArchived,
      ...(status ? { assetStatus: status } : {}),
      ...(warrantyWithinDays ? { warrantyWithinDays } : {}),
    }),
    [includeArchived, status, warrantyWithinDays],
  );
  const report = useQuery(api.reporting.run, allowed ? { family, filters } : "skip");
  const saved = useQuery(api.reporting.listSaved, allowed ? {} : "skip");
  const exported = useQuery(
    api.reporting.exportDocument,
    allowed && exportJob ? { family, filters, format: exportJob.format } : "skip",
  );
  const save = useMutation(api.reporting.save);
  const removeSaved = useMutation(api.reporting.removeSaved);

  useEffect(() => {
    if (!exported || !exportJob) {
      return;
    }
    const blob = new Blob([exported.body], { type: exported.contentType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = exported.filename;
    link.click();
    URL.revokeObjectURL(url);
    setExportJob(null);
  }, [exported, exportJob]);

  if (access === undefined || (allowed && (report === undefined || saved === undefined))) {
    return <p className="text-sm text-muted-foreground">Loading reports…</p>;
  }
  if (!allowed || !report || !saved) {
    return (
      <Alert>
        <AlertTitle>Reports are closed</AlertTitle>
        <AlertDescription>Saved filters and exports require the reports permission.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Six families for this company. Excel is a SpreadsheetML file and PDF is text. Financial rows use a
          provisional 36-month straight-line policy and skip assets without purchase data. Archived rows stay out
          until you include them.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{REPORT_FAMILY_LABELS[family]}</CardTitle>
          <CardDescription>{report.summary.join(" ")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-sm">
              Family
              <select
                className="h-9 rounded-md border bg-background px-3"
                value={family}
                onChange={(event) => setFamily(event.target.value as ReportFamily)}
              >
                {REPORT_FAMILIES.map((item) => (
                  <option key={item} value={item}>
                    {REPORT_FAMILY_LABELS[item]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Status
              <select
                className="h-9 rounded-md border bg-background px-3"
                value={status}
                onChange={(event) => setStatus(event.target.value as AssetStatus | "")}
              >
                <option value="">Any</option>
                {ASSET_STATUSES.map((item) => (
                  <option key={item} value={item}>
                    {ASSET_STATUS_LABELS[item]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Warranty within days
              <Input value={warrantyDays} onChange={(event) => setWarrantyDays(event.target.value)} inputMode="numeric" />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(event) => setIncludeArchived(event.target.checked)}
              />
              Include archived
            </label>
          </div>
          {report.capped ? <p className="text-sm text-muted-foreground">This view is capped. Export includes a wider cap.</p> : null}
          {report.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No rows for this filter. Sample alerts do not invent assets.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  {report.headers.map((header) => (
                    <TableHead key={header}>{header}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.rows.map((row, index) => (
                  <TableRow key={`${row[0] ?? "row"}-${index}`}>
                    {row.map((cell, cellIndex) => (
                      <TableCell key={`${cellIndex}-${cell}`}>{cell}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setExportJob({ format: "excel" })}>
              Export Excel
            </Button>
            <Button type="button" variant="outline" onClick={() => setExportJob({ format: "pdf" })}>
              Export PDF
            </Button>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Saved filters</CardTitle>
          <CardDescription>Filters belong to you inside this company. Another person cannot open them.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Input value={name} placeholder="Filter name" onChange={(event) => setName(event.target.value)} />
            <Button
              type="button"
              onClick={() => {
                void save({ name, family, filters })
                  .then(() => {
                    setName("");
                    toast.success("Filter saved.");
                  })
                  .catch((error: unknown) => toast.error(readConvexError(error, "Could not save the filter.")));
              }}
            >
              Save current filter
            </Button>
          </div>
          {saved.saved.length === 0 ? <p className="text-sm text-muted-foreground">No saved filters yet.</p> : null}
          {saved.saved.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
              <div>
                <p className="text-sm font-medium">{item.name}</p>
                <p className="text-xs text-muted-foreground">{REPORT_FAMILY_LABELS[item.family]}</p>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setFamily(item.family);
                    setIncludeArchived(item.filters.includeArchived);
                    setStatus(item.filters.assetStatus ?? "");
                    setWarrantyDays(item.filters.warrantyWithinDays ? String(item.filters.warrantyWithinDays) : "");
                  }}
                >
                  Apply
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    void removeSaved({ savedId: item.id }).catch((error: unknown) =>
                      toast.error(readConvexError(error, "Could not remove the filter.")),
                    );
                  }}
                >
                  Remove
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function warrantyWindow(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3650) {
    return undefined;
  }
  return parsed;
}
