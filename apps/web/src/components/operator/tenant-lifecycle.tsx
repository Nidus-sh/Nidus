import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "~/components/operator/confirm-dialog";
import { formatWhen } from "~/components/operator/format";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { deleteConfirmed, lifecycleActions } from "~/lib/tenant-lifecycle";

export type TenantLifecycle = {
  archivedAt: number | null;
  archivedFromStatus: string | null;
  originalSlug: string | null;
  slugReleasedAt: number | null;
  deletionStartedAt: number | null;
  deletionTable: string | null;
  deletionDeletedRows: number;
};

type DialogKind = "archive" | "archiveRelease" | "release" | "restore" | "delete" | null;


export function TenantLifecycleCard({
  slug,
  name,
  status,
  lifecycle,
  onSlugChange,
}: {
  slug: string;
  name: string;
  status: string;
  lifecycle: TenantLifecycle;
  onSlugChange: (slug: string) => void;
}) {
  const archive = useMutation(api.tenantLifecycle.archiveTenant);
  const release = useMutation(api.tenantLifecycle.releaseSubdomain);
  const restore = useMutation(api.tenantLifecycle.restoreTenant);
  const remove = useMutation(api.tenantLifecycle.deleteTenantPermanently);
  const resume = useMutation(api.tenantLifecycle.resumeTenantDeletion);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [pending, setPending] = useState(false);
  const [typed, setTyped] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const shownSlug = lifecycle.originalSlug ?? slug;
  const archived = status === "archived";
  const released = lifecycle.slugReleasedAt !== null;
  const deleting = lifecycle.deletionStartedAt !== null;
  const actions = lifecycleActions({ status, slugReleasedAt: lifecycle.slugReleasedAt, deletionStartedAt: lifecycle.deletionStartedAt });

  async function run(work: () => Promise<void>) {
    setPending(true);
    try {
      await work();
      setDialog(null);
    } catch (caught) {
      toast.error(readConvexError(caught, "That change failed."));
    } finally {
      setPending(false);
    }
  }

  function open(kind: DialogKind) {
    setTyped("");
    setRestoreError(null);
    setNewSlug(shownSlug);
    setDialog(kind);
  }

  if (deleting) {
    return (
      <Card className="border-destructive/50">
        <CardHeader>
          <CardTitle className="text-destructive">Deleting {name}</CardTitle>
          <CardDescription>
            Started {formatWhen(lifecycle.deletionStartedAt!)}. Data is removed in small background batches. The subdomain{" "}
            <span className="font-mono">{shownSlug}</span> is already free.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p data-testid="deletion-progress">
            {lifecycle.deletionDeletedRows.toLocaleString()} records removed
            {lifecycle.deletionTable ? ` · now clearing ${lifecycle.deletionTable}` : ""}
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() =>
              void run(async () => {
                await resume({ slug });
                toast.success("Deletion resumed.");
              })
            }
          >
            Resume deletion
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle>Lifecycle</CardTitle>
        <CardDescription>
          {archived
            ? `Archived ${lifecycle.archivedAt ? formatWhen(lifecycle.archivedAt) : ""}. Data is kept and nobody can sign in. ${
                released
                  ? `The subdomain ${shownSlug} was released and can be used by another company.`
                  : `The subdomain ${shownSlug} is still held by this company.`
              }`
            : "Archive hides this company and blocks sign-in but keeps every record. Restore undoes it. Permanent delete is only available after archiving."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {actions.includes("restore") ? (
          <Button type="button" onClick={() => open("restore")}>
            Restore
          </Button>
        ) : null}
        {actions.includes("release") ? (
          <Button type="button" variant="outline" onClick={() => open("release")}>
            Release subdomain
          </Button>
        ) : null}
        {actions.includes("delete") ? (
          <Button type="button" variant="destructive" onClick={() => open("delete")}>
            Delete permanently
          </Button>
        ) : null}
        {actions.includes("archive") ? (
          <Button type="button" variant="outline" className="border-destructive/50 text-destructive" onClick={() => open("archive")}>
            Archive
          </Button>
        ) : null}
        {actions.includes("archiveRelease") ? (
          <Button type="button" variant="outline" className="border-destructive/50 text-destructive" onClick={() => open("archiveRelease")}>
            Archive and release subdomain
          </Button>
        ) : null}
      </CardContent>

      <ConfirmDialog
        open={dialog === "archive" || dialog === "archiveRelease"}
        title={`Archive ${name}?`}
        description={
          dialog === "archiveRelease"
            ? `Everyone is signed out and can't sign in. Records are kept. The subdomain ${shownSlug} is freed for a new company now; restoring may need a new subdomain. This writes an audit event.`
            : `Everyone is signed out and can't sign in. Records are kept and ${shownSlug} stays reserved. You can restore it later. This writes an audit event.`
        }
        confirmLabel={dialog === "archiveRelease" ? "Archive and release" : "Archive"}
        destructive
        pending={pending}
        onOpenChange={(next) => (next ? undefined : setDialog(null))}
        onConfirm={() =>
          void run(async () => {
            const result = await archive({ slug, releaseSlug: dialog === "archiveRelease" });
            toast.success(result.slugReleased ? "Archived. The subdomain is free." : "Company archived.");
            if (result.slug !== slug) onSlugChange(result.slug);
          })
        }
      />
      <ConfirmDialog
        open={dialog === "release"}
        title={`Release ${shownSlug}?`}
        description="Another company can sign up or be provisioned with this subdomain. If it's taken before you restore, this company needs a new subdomain. This writes an audit event."
        confirmLabel="Release subdomain"
        destructive
        pending={pending}
        onOpenChange={(next) => (next ? undefined : setDialog(null))}
        onConfirm={() =>
          void run(async () => {
            const result = await release({ slug });
            toast.success("Subdomain released.");
            onSlugChange(result.slug);
          })
        }
      />
      <ConfirmDialog
        open={dialog === "restore"}
        title={`Restore ${name}?`}
        description={
          lifecycle.archivedFromStatus === "suspended"
            ? "The company returns to suspended, as it was before archiving. Reactivate it afterwards to allow sign-in. This writes an audit event."
            : "The company returns to active and people can sign in again. This writes an audit event."
        }
        confirmLabel="Restore"
        pending={pending}
        onOpenChange={(next) => (next ? undefined : setDialog(null))}
        onConfirm={() => {
          setRestoreError(null);
          void (async () => {
            setPending(true);
            try {
              const result = await restore(released ? { slug, newSlug: newSlug.trim() } : { slug });
              toast.success(`Restored at ${result.slug}.`);
              setDialog(null);
              if (result.slug !== slug) onSlugChange(result.slug);
            } catch (caught) {
              setRestoreError(readConvexError(caught, "Restore failed."));
            } finally {
              setPending(false);
            }
          })();
        }}
      >
        {released ? (
          <Field>
            <FieldLabel htmlFor="restore-slug">Subdomain</FieldLabel>
            <Input id="restore-slug" value={newSlug} autoComplete="off" onChange={(event) => setNewSlug(event.target.value)} />
            <FieldDescription>The released subdomain was {shownSlug}. Keep it if it's still free, or choose a new one.</FieldDescription>
          </Field>
        ) : null}
        {restoreError ? (
          <Alert variant="destructive">
            <AlertTitle>Can't restore yet</AlertTitle>
            <AlertDescription>{restoreError}</AlertDescription>
          </Alert>
        ) : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === "delete"}
        title={`Permanently delete ${name}?`}
        description="This deletes every user, sign-in, session, asset, ticket, file, SSO secret, and audit record of this company. It can't be undone. The subdomain is freed."
        confirmLabel="Delete permanently"
        destructive
        confirmDisabled={!deleteConfirmed(typed, shownSlug)}
        pending={pending}
        onOpenChange={(next) => (next ? undefined : setDialog(null))}
        onConfirm={() =>
          void run(async () => {
            await remove({ slug, confirmSlug: typed.trim().toLowerCase() });
            toast.success("Deletion started. It finishes in the background.");
          })
        }
      >
        <Field>
          <FieldLabel htmlFor="delete-confirm">
            Type <span className="font-mono">{shownSlug}</span> to confirm
          </FieldLabel>
          <Input id="delete-confirm" value={typed} autoComplete="off" onChange={(event) => setTyped(event.target.value)} />
        </Field>
      </ConfirmDialog>
    </Card>
  );
}
