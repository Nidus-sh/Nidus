import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";

export const Route = createFileRoute("/_app/admin/audit")({
  component: AuditPage,
});

function AuditPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  const allowed = access?.permissions.includes("admin.access") ?? false;
  const audit = useQuery(api.reporting.listAudit, allowed ? {} : "skip");
  const recovery = useQuery(api.reporting.recoveryHistory, allowed ? {} : "skip");
  const check = useMutation(api.reporting.recoveryCheck);

  if (access === undefined || (allowed && (audit === undefined || recovery === undefined))) {
    return <p className="text-sm text-muted-foreground">Loading audit…</p>;
  }
  if (!allowed || !audit || !recovery) {
    return (
      <Alert>
        <AlertTitle>Administration is closed</AlertTitle>
        <AlertDescription>Audit and recovery checks require the Admin role.</AlertDescription>
      </Alert>
    );
  }

  const latest = recovery.checks[0] ?? null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Audit and recovery</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Events are for this company only. The recovery check records posture against a provisional RPO of{" "}
          {recovery.rpoHours} hours and RTO of {recovery.rtoHours} hours. It does not restore data, delete rows, or
          archive assets.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Recovery posture</CardTitle>
          <CardDescription>
            {latest
              ? `${latest.posture} at ${new Date(latest.checkedAt).toISOString().slice(0, 16).replace("T", " ")} UTC`
              : "No check has been recorded yet."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {latest ? <p className="text-sm text-muted-foreground">{latest.notes}</p> : null}
          <Button
            type="button"
            onClick={() => {
              void check({})
                .then((result) => toast.success(`Recovery posture: ${result.posture}.`))
                .catch((error: unknown) => toast.error(readConvexError(error, "Could not record the check.")));
            }}
          >
            Record recovery check
          </Button>
          {recovery.checks.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Posture</TableHead>
                  <TableHead>Active</TableHead>
                  <TableHead>Archived</TableHead>
                  <TableHead>Missing files</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recovery.checks.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{new Date(row.checkedAt).toISOString().slice(0, 16).replace("T", " ")}</TableCell>
                    <TableCell>
                      <Badge variant={row.posture === "gap" ? "destructive" : "secondary"}>{row.posture}</Badge>
                    </TableCell>
                    <TableCell>{row.activeAssets}</TableCell>
                    <TableCell>{row.archivedAssets}</TableCell>
                    <TableCell>{row.attachmentsMissingStorage}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Audit log</CardTitle>
          <CardDescription>Latest events written with a change in this company.</CardDescription>
        </CardHeader>
        <CardContent>
          {audit.events.length === 0 ? (
            <p className="text-sm text-muted-foreground">No audit events yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Entity</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {audit.events.map((event) => (
                  <TableRow key={event.id}>
                    <TableCell>{new Date(event.createdAt).toISOString().slice(0, 16).replace("T", " ")}</TableCell>
                    <TableCell>{event.action}</TableCell>
                    <TableCell>{event.actorName}</TableCell>
                    <TableCell>
                      {event.entityTable}
                      {event.detail ? <p className="max-w-md truncate text-xs text-muted-foreground">{event.detail}</p> : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
