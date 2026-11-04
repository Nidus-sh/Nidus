import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { OptionSelect } from "~/components/option-select";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Input } from "~/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldLabel } from "~/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";

export const Route = createFileRoute("/_app/discovery")({
  component: DiscoveryPage,
});

const BUCKETS = [
  ["new", "New"],
  ["proposed", "Proposed links"],
  ["conflict", "Conflicts"],
  ["ignored", "Ignored"],
  ["approved", "Approvals"],
  ["absent", "Missing"],
] as const;

type Bucket = (typeof BUCKETS)[number][0];

function DiscoveryPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  const allowed = access?.permissions.includes("discovery.read") ?? false;
  const [bucket, setBucket] = useState<Bucket>("new");
  const queue = useQuery(api.discovery.queue, allowed ? { bucket } : "skip");

  if (access === undefined || (allowed && queue === undefined)) {
    return <p className="text-sm text-muted-foreground">Loading discovery…</p>;
  }
  if (!allowed || !queue) {
    return (
      <Alert>
        <AlertTitle>Discovery is closed</AlertTitle>
        <AlertDescription>This role cannot read the approval queue.</AlertDescription>
      </Alert>
    );
  }

  const canApprove = access.permissions.includes("discovery.approve");
  const canAdmin = access.permissions.includes("admin.access");

  return (
    <DiscoveryQueue
      bucket={bucket}
      onBucket={setBucket}
      queue={queue}
      canApprove={canApprove}
      canAdmin={canAdmin}
    />
  );
}

function DiscoveryQueue({
  bucket,
  onBucket,
  queue,
  canApprove,
  canAdmin,
}: {
  bucket: Bucket;
  onBucket: (bucket: Bucket) => void;
  queue: NonNullable<ReturnType<typeof useQuery<typeof api.discovery.queue>>>;
  canApprove: boolean;
  canAdmin: boolean;
}) {
  const loadSample = useMutation(api.discovery.loadSample);
  const syncNow = useMutation(api.discovery.syncNow);
  const categories = useQuery(api.categories.list, canApprove ? {} : "skip");
  const [categoryId, setCategoryId] = useState("");
  const failures = [queue.health.intune, queue.health.datto].filter(
    (provider) => provider.lastStatus === "failed" || provider.problem,
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Discovery</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Intune and Datto devices stay source records until someone approves a create or a
          link. Sync never assigns, retires, or deletes an official asset. A device that
          disappears is flagged as missing.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <HealthCard title="Intune" health={queue.health.intune} />
        <HealthCard title="Datto RMM" health={queue.health.datto} />
      </div>
      {failures.length > 0 ? (
        <Alert variant="destructive">
          <AlertTitle>A source sync needs attention</AlertTitle>
          <AlertDescription>
            {failures
              .map((provider) => provider.lastError || provider.problem)
              .filter(Boolean)
              .join(" ")}{" "}
            {canAdmin ? (
              <Link to="/admin/integrations" className="underline underline-offset-4">
                Review integrations
              </Link>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        spacing={2}
        value={bucket}
        onValueChange={(value) => {
          if (value) {
            onBucket(value as Bucket);
          }
        }}
        className="flex-wrap justify-start"
        aria-label="Discovery queue"
      >
        {BUCKETS.map(([value, label]) => (
          <ToggleGroupItem key={value} value={value}>
            {label}
            <span className="font-mono text-xs">{queue.counts[value]}</span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <div className="flex flex-wrap items-end gap-3">
        {canApprove ? (
          <Field className="min-w-56">
            <FieldLabel htmlFor="discovery-category">Category for a new asset</FieldLabel>
            <OptionSelect
              id="discovery-category"
              value={categoryId}
              onValueChange={setCategoryId}
              placeholder="Choose a category"
              options={(categories?.categories ?? [])
                .filter((category) => category.kind !== "stock" && !category.isArchived)
                .map((category) => ({ value: category.id, label: category.name }))}
            />
          </Field>
        ) : null}
        {canApprove && queue.sampleSyncAllowed ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              void loadSample({})
                .then(() => toast.success("Sample devices loaded. No assets were created."))
                .catch((error: unknown) => toast.error(readConvexError(error, "Sample sync failed.")));
            }}
          >
            Load sample devices
          </Button>
        ) : null}
        {canAdmin ? (
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void syncNow({ provider: "intune" })
                  .then(() => toast.success("Intune sync started"))
                  .catch((error: unknown) => toast.error(readConvexError(error, "Intune sync was not started.")));
              }}
            >
              Sync Intune
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void syncNow({ provider: "datto" })
                  .then(() => toast.success("Datto sync started"))
                  .catch((error: unknown) => toast.error(readConvexError(error, "Datto sync was not started.")));
              }}
            >
              Sync Datto
            </Button>
          </>
        ) : null}
      </div>
      {queue.candidates.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Nothing in this queue</CardTitle>
            <CardDescription>
              {queue.sampleSyncAllowed
                ? "Load sample devices to review matches without Intune or Datto credentials."
                : "Hourly sync fills this queue. An empty source list flags absence and leaves assets in place."}
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Source</TableHead>
              <TableHead>Device</TableHead>
              <TableHead>Serial</TableHead>
              <TableHead>Review</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {queue.candidates.map((candidate) => (
              <TableRow key={candidate.id}>
                <TableCell className="capitalize">{candidate.source}</TableCell>
                <TableCell>
                  <div className="font-medium">{candidate.displayName}</div>
                  <div className="text-xs text-muted-foreground">
                    {[candidate.manufacturer, candidate.model].filter(Boolean).join(" ") || "No model"}
                  </div>
                </TableCell>
                <TableCell className="font-mono text-xs">{candidate.serialRaw ?? "—"}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {candidate.proposedAssetTag ? (
                      <Badge variant="secondary">Link {candidate.proposedAssetTag}</Badge>
                    ) : null}
                    {candidate.absentSince ? <Badge variant="outline">Missing from source</Badge> : null}
                    {candidate.assetDeletedAt ? (
                      <Badge variant="destructive" title="A person deleted the asset. Auto-approve skips this device.">
                        Asset deleted · needs review
                      </Badge>
                    ) : null}
                    {candidate.conflictFlags.map((flag) => (
                      <Badge key={flag} variant="outline">
                        {flag}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell className="text-right">
                  {canApprove ? (
                    <CandidateActions candidate={candidate} categoryId={categoryId} bucket={bucket} />
                  ) : (
                    <span className="text-xs text-muted-foreground">Read only</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {queue.capped ? (
        <p className="text-xs text-muted-foreground">Showing the first 50 candidates in this queue.</p>
      ) : null}
    </div>
  );
}

function CandidateActions({
  candidate,
  categoryId,
  bucket,
}: {
  candidate: {
    id: string;
    proposedAssetId: string | null;
    status: string;
  };
  categoryId: string;
  bucket: Bucket;
}) {
  const decide = useMutation(api.discovery.decide);
  const reopen = useMutation(api.discovery.reopen);
  const [tag, setTag] = useState("");

  if (bucket === "approved") {
    return <span className="text-xs text-muted-foreground">Approved</span>;
  }
  if (candidate.status === "ignored") {
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => {
          void reopen({ candidateId: candidate.id as never })
            .then(() => toast.success("Candidate reopened"))
            .catch((error: unknown) => toast.error(readConvexError(error, "Could not reopen.")));
        }}
      >
        Reopen
      </Button>
    );
  }

  const run = (decision: "approve_create" | "approve_link" | "ignore" | "reject") => {
    void decide({
      candidateId: candidate.id as never,
      decision,
      ...(decision === "approve_create" && categoryId ? { categoryId: categoryId as never } : {}),
      ...(decision === "approve_link" && tag.trim() ? { assetTag: tag.trim() } : {}),
      ...(decision === "approve_link" && !tag.trim() && candidate.proposedAssetId
        ? { assetId: candidate.proposedAssetId as never }
        : {}),
    })
      .then((result) =>
        toast.success(
          decision === "approve_create" && result.assetTag
            ? `Created asset ${result.assetTag}`
            : decision === "approve_link"
              ? "Asset updated by approval"
              : "Queue updated",
        ),
      )
      .catch((error: unknown) => toast.error(readConvexError(error, "The decision was rejected.")));
  };

  return (
    <div className="flex flex-col items-end gap-2">
      <Input
        value={tag}
        onChange={(event) => setTag(event.target.value)}
        placeholder="Link tag"
        className="h-8 w-28 font-mono text-xs"
        aria-label="Asset tag to link"
      />
      <div className="flex flex-wrap justify-end gap-1">
        <Button type="button" size="sm" onClick={() => run("approve_link")}>
          Link
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={() => run("approve_create")}>
          Create
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => run("ignore")}>
          Ignore
        </Button>
      </div>
    </div>
  );
}

function HealthCard({
  title,
  health,
}: {
  title: string;
  health: {
    enabled: boolean;
    configured: boolean;
    source: "database" | "environment" | "unconfigured";
    problem: string | null;
    lastStatus: "running" | "succeeded" | "failed" | null;
    lastFinishedAt: number | null;
    lastError: string | null;
  };
}) {
  const tone = health.lastStatus === "failed" || health.problem ? "destructive" : "secondary";
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {health.enabled ? "Enabled" : "Disabled"} · {sourceLabel(health.source)}
          {health.configured ? "" : " · credentials missing"}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        <Badge variant={health.lastStatus === "failed" ? "outline" : tone}>
          {health.lastStatus ? `Last sync ${health.lastStatus}` : "No sync yet"}
        </Badge>
        <p className="text-muted-foreground">Finished {formatTime(health.lastFinishedAt)}</p>
        {health.lastError ? <p>{health.lastError}</p> : null}
        {health.problem ? <p>{health.problem}</p> : null}
      </CardContent>
    </Card>
  );
}

function sourceLabel(source: "database" | "environment" | "unconfigured") {
  if (source === "database") return "Saved in Nidus";
  if (source === "environment") return "Bootstrap from environment";
  return "Not configured";
}

function formatTime(value: number | null) {
  if (!value) return "not yet";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(value);
}
