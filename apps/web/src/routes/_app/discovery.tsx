import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import {
  FilterSelect,
  Page,
  PageHeader,
  StatGrid,
  StatTile,
  TableFrame,
  TableMessage,
  Toolbar,
} from "~/components/page-kit";
import { ToneBadge } from "~/components/status-badges";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Input } from "~/components/ui/input";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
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

  const syncButtons = canAdmin ? (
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
        <RefreshCw />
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
        <RefreshCw />
        Sync Datto
      </Button>
    </>
  ) : null;

  return (
    <Page>
      <PageHeader
        title="Discovery"
        description="Devices Intune and Datto report. Nothing becomes an official asset until someone approves it."
        actions={
          <>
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
            {syncButtons}
          </>
        }
      />

      <StatGrid>
        <StatTile
          label="Waiting for review"
          value={queue.counts.new + queue.counts.proposed}
          tone={queue.counts.new + queue.counts.proposed > 0 ? "warn" : undefined}
          onClick={() => onBucket("new")}
          active={bucket === "new"}
        />
        <StatTile
          label="Conflicts"
          value={queue.counts.conflict}
          tone={queue.counts.conflict > 0 ? "bad" : undefined}
          onClick={() => onBucket("conflict")}
          active={bucket === "conflict"}
        />
        <HealthTile title="Intune" health={queue.health.intune} />
        <HealthTile title="Datto RMM" health={queue.health.datto} />
      </StatGrid>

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

      <Tabs value={bucket} onValueChange={(value) => onBucket(value as Bucket)} className="gap-4">
        <TabsList className="w-full justify-start overflow-x-auto overflow-y-hidden [scrollbar-width:none] sm:w-auto">
          {BUCKETS.map(([value, label]) => (
            <TabsTrigger key={value} value={value}>
              {label}
              {queue.counts[value] > 0 ? (
                <Badge variant="secondary" className="ml-1 px-1.5 tabular-nums">
                  {queue.counts[value]}
                </Badge>
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="flex flex-col gap-3">
        {canApprove && bucket !== "approved" && bucket !== "ignored" ? (
          <Toolbar>
            <span className="text-sm text-muted-foreground">New assets go in</span>
            <FilterSelect
              id="discovery-category"
              ariaLabel="Category for a new asset"
              value={categoryId}
              onValueChange={setCategoryId}
              placeholder="Choose a category"
              options={(categories?.categories ?? [])
                .filter((category) => category.kind !== "stock" && !category.isArchived)
                .map((category) => ({ value: category.id, label: category.name }))}
            />
          </Toolbar>
        ) : null}
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Device</TableHead>
                <TableHead className="hidden md:table-cell">Serial</TableHead>
                <TableHead className="hidden sm:table-cell">Source</TableHead>
                <TableHead>Review</TableHead>
                <TableHead className="text-right">{canApprove ? "Decide" : ""}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {queue.candidates.length === 0 ? (
                <TableMessage colSpan={5}>
                  {queue.sampleSyncAllowed
                    ? "Nothing here. Load sample devices to review matches without Intune or Datto credentials."
                    : "Nothing in this queue. Hourly sync fills it."}
                </TableMessage>
              ) : (
                queue.candidates.map((candidate) => (
                  <TableRow key={candidate.id}>
                    <TableCell>
                      <div className="font-medium">{candidate.displayName}</div>
                      <div className="text-xs text-muted-foreground">
                        {[candidate.manufacturer, candidate.model].filter(Boolean).join(" ") || "No model"}
                      </div>
                    </TableCell>
                    <TableCell className="hidden font-mono text-xs md:table-cell">{candidate.serialRaw ?? "—"}</TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <ToneBadge>{candidate.source === "intune" ? "Intune" : "Datto"}</ToneBadge>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {candidate.proposedAssetTag ? <ToneBadge tone="info">Matches {candidate.proposedAssetTag}</ToneBadge> : null}
                        {candidate.absentSince ? <ToneBadge tone="warn">Missing from source</ToneBadge> : null}
                        {candidate.assetDeletedAt ? <ToneBadge tone="bad">Asset deleted · needs review</ToneBadge> : null}
                        {candidate.conflictFlags.map((flag) => (
                          <ToneBadge key={flag} tone="bad">
                            {flag.replace(/_/g, " ")}
                          </ToneBadge>
                        ))}
                        {!candidate.proposedAssetTag &&
                        !candidate.absentSince &&
                        !candidate.assetDeletedAt &&
                        candidate.conflictFlags.length === 0 ? (
                          <span className="text-xs text-muted-foreground">New device</span>
                        ) : null}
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
                ))
              )}
            </TableBody>
          </Table>
        </TableFrame>
        {queue.capped ? <p className="text-sm text-muted-foreground">Showing the first 50 devices in this queue.</p> : null}
      </div>
    </Page>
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
    <div className="flex flex-wrap items-center justify-end gap-1">
      <Input
        value={tag}
        onChange={(event) => setTag(event.target.value.toUpperCase())}
        placeholder="Tag to link"
        className="h-8 w-28 font-mono text-xs"
        aria-label="Asset tag to link"
      />
      <div className="flex gap-1">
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

function HealthTile({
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
  const failed = health.lastStatus === "failed" || Boolean(health.problem);
  const value = !health.configured
    ? "Not set up"
    : !health.enabled
      ? "Off"
      : failed
        ? "Failing"
        : health.lastStatus === "running"
          ? "Syncing"
          : health.lastStatus === "succeeded"
            ? "Healthy"
            : "No sync yet";
  return (
    <StatTile
      label={title}
      value={<span className="text-lg">{value}</span>}
      tone={failed ? "bad" : health.lastStatus === "succeeded" && health.enabled ? "good" : undefined}
      hint={health.lastFinishedAt ? `Last sync ${formatTime(health.lastFinishedAt)}` : sourceLabel(health.source)}
    />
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
