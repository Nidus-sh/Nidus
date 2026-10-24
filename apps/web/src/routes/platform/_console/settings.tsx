import { api } from "@itam/convex/api";
import { readConvexError, type PlatformTenets } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "~/components/operator/confirm-dialog";
import { TenetFields } from "~/components/operator/tenet-fields";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";

export const Route = createFileRoute("/platform/_console/settings")({
  component: SettingsPage,
});

function SettingsPage() {
  const tenets = useQuery(api.platform.getTenets, {});
  const update = useMutation(api.platform.updateTenets);
  const [draft, setDraft] = useState<PlatformTenets | null>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (tenets && !draft) {
      setDraft(tenets.tenets);
    }
  }, [tenets, draft]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Product tenets</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          These are the platform defaults. A company override replaces them for that company, except signup, which stays here.
          Empty settings keep the safe behavior. Saving writes an audit event. The apex in use
          {tenets ? ` is ${tenets.apexDomain}` : ""}. Public signup is {tenets?.signupEnabled ? "open" : "closed"}.
        </p>
      </div>
      {draft ? <TenetFields value={draft} onChange={setDraft} includeSignup idPrefix="global" /> : <Skeleton className="h-64" />}
      <div>
        <Button type="button" disabled={!draft} onClick={() => setOpen(true)}>
          Save global tenets
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        title="Save global tenets?"
        description="This changes product behavior for every company that does not store an override. Tag uniqueness stays on. The change is audited."
        confirmLabel="Save tenets"
        pending={pending}
        onOpenChange={setOpen}
        onConfirm={() => {
          if (!draft) {
            return;
          }
          setPending(true);
          void update({ tenets: draft })
            .then((result) => {
              setDraft(result.tenets);
              toast.success("Global tenets saved.");
              setOpen(false);
            })
            .catch((caught: unknown) => toast.error(readConvexError(caught, "Save failed.")))
            .finally(() => setPending(false));
        }}
      />
    </div>
  );
}
