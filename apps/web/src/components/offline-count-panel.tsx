import { api } from "@itam/convex/api";
import {
  applyScanToDraft,
  createOfflineCountDraft,
  readConvexError,
  removeCountLine,
  runCountSyncBatches,
  setLineQuantity,
  type OfflineCountDraft,
} from "@itam/shared";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { loadWebCountDraft, saveWebCountDraft } from "~/lib/offline-counts";
import { BlockSkeleton } from "~/components/loading";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

export function OfflineCountPanel() {
  const sync = useMutation(api.counts.sync);
  const [draft, setDraft] = useState<OfflineCountDraft | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDraft(loadWebCountDraft());
  }, []);

  function update(next: OfflineCountDraft) {
    setDraft(next);
    saveWebCountDraft(next);
  }

  if (!draft) {
    return <BlockSkeleton label="Loading the offline count…" />;
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-4">
      <div>
        <h2 className="text-sm font-medium">Offline count</h2>
        <p className="text-sm text-muted-foreground">
          Lines stay in this browser until you sync. Type a tag, SKU: code, or LOC: code to simulate a scan.
          Sync records variances and does not change on-hand.
        </p>
      </div>
      <Field>
        <FieldLabel htmlFor="count-location">Location code</FieldLabel>
        <Input
          id="count-location"
          value={draft.locationCode}
          autoCapitalize="characters"
          disabled={draft.syncedLineKeys.length > 0}
          onChange={(event) => update({ ...draft, locationCode: event.target.value.toUpperCase() })}
        />
      </Field>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          update(applyScanToDraft(draft, code));
          setCode("");
        }}
      >
        <Field>
          <FieldLabel htmlFor="count-code">Code</FieldLabel>
          <Input id="count-code" value={code} onChange={(event) => setCode(event.target.value)} />
        </Field>
        <Button type="submit">Add line</Button>
      </form>
      <ul className="flex flex-col gap-2 text-sm">
        {draft.lines.map((line) => (
          <li key={line.clientLineKey} className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs">{line.scannedCode}</span>
            <Input
              className="w-24"
              disabled={draft.syncedLineKeys.includes(line.clientLineKey)}
              value={String(line.countedQuantity)}
              inputMode="numeric"
              onChange={(event) => update(setLineQuantity(draft, line.clientLineKey, Number(event.target.value)))}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={draft.syncedLineKeys.includes(line.clientLineKey)}
              onClick={() => update(removeCountLine(draft, line.clientLineKey))}
            >
              Remove
            </Button>
          </li>
        ))}
        {draft.lines.length === 0 ? <li className="text-muted-foreground">No lines captured yet.</li> : null}
      </ul>
      <Button
        type="button"
        disabled={busy || draft.lines.length === 0}
        onClick={() => {
          setBusy(true);
          const locationCode = draft.locationCode.trim();
          void runCountSyncBatches(
            draft,
            (batch) =>
              sync({
                clientSessionKey: draft.clientSessionKey,
                ...(locationCode ? { locationCode } : {}),
                lines: batch.lines.map((line) => ({
                  clientLineKey: line.clientLineKey,
                  scannedCode: line.scannedCode,
                  countedQuantity: line.countedQuantity,
                  ...(line.note ? { note: line.note } : {}),
                })),
              }),
            async (next) => update(next),
          )
            .then((outcome) => {
              if (outcome.status === "partial") {
                const done = outcome.draft.syncedLineKeys.length;
                toast.error(
                  `${readConvexError(outcome.error, "Sync stopped.")} ${done} of ${outcome.draft.lines.length} lines are synced; sync again to send the rest.`,
                );
                return;
              }
              update(createOfflineCountDraft());
              toast.success(
                outcome.totals.applied === 0
                  ? "Those lines were already synced. On-hand was not changed."
                  : `Synced ${outcome.totals.applied} lines. ${outcome.totals.discrepancies} discrepancies. On-hand was not changed.`,
              );
            })
            .finally(() => setBusy(false));
        }}
      >
        Sync count
      </Button>
    </div>
  );
}
