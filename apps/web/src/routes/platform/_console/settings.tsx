import { api } from "@itam/convex/api";
import { readConvexError, type PlatformTenets } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "~/components/operator/confirm-dialog";
import { TenetFields } from "~/components/operator/tenet-fields";
import { Page, PageHeader, StatGrid, StatTile } from "~/components/page-kit";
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
    <Page>
      <PageHeader
        title="Product tenets"
        description="Platform defaults. A company override replaces them for that company, except signup, which stays here."
        actions={
          <Button type="button" disabled={!draft} onClick={() => setOpen(true)}>
            Save global tenets
          </Button>
        }
      />
      <StatGrid className="lg:grid-cols-3">
        <StatTile label="Apex domain" value={<span className="font-mono text-lg">{tenets?.apexDomain ?? "–"}</span>} />
        <StatTile
          label="Public signup"
          value={tenets ? (tenets.signupEnabled ? "Open" : "Closed") : null}
          tone={tenets?.signupEnabled ? "warn" : undefined}
          hint="Company signup on the apex"
        />
        <StatTile label="On save" value="Audited" hint="Empty settings keep the safe behavior" />
      </StatGrid>
      {draft ? <TenetFields value={draft} onChange={setDraft} includeSignup idPrefix="global" /> : <Skeleton className="h-64 rounded-lg" />}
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
    </Page>
  );
}
