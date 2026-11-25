import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { WIPE_METHODS, WIPE_METHOD_LABELS, readConvexError, type AssetOwnership, type WipeMethod } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { OptionSelect } from "~/components/option-select";
import { DetailList, Section } from "~/components/page-kit";
import { formatDay, todayDay } from "~/components/projects-kit";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";

/**
 * Sending leased or rented gear back to the lessor. Shown only for assets the
 * company doesn't own; works without the Maintenance module.
 */
export function LeaseReturn({ assetId, ownership }: { assetId: Id<"assets">; ownership: AssetOwnership }) {
  const leasedOrRented = ownership === "leased" || ownership === "rented";
  const state = useQuery(api.leaseReturns.forAsset, leasedOrRented ? { assetId } : "skip");
  const undo = useMutation(api.leaseReturns.undoReturn);
  const [open, setOpen] = useState(false);
  const [undoing, setUndoing] = useState(false);
  if (!leasedOrRented || !state) return null;
  if (!state.returned && !state.canReturn && !state.assetHeld) return null;

  return (
    <Section title="Lease return">
      <div className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
        {state.returned ? (
          <>
            <DetailList
              items={[
                ["Returned", formatDay(state.returned.returnedDay)],
                ["To", state.returned.lessor],
                ["Data wipe", WIPE_METHOD_LABELS[state.returned.wipeMethod]],
                ["Wipe certificate", state.returned.wipeCertificateRef],
              ]}
            />
            {state.returned.notes ? <p className="whitespace-pre-wrap text-muted-foreground">{state.returned.notes}</p> : null}
            {state.canUndo ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-start"
                disabled={undoing}
                onClick={() => {
                  setUndoing(true);
                  void undo({ assetId })
                    .then(() => toast.success("Return undone. The asset has its earlier status again."))
                    .catch((error: unknown) => toast.error(readConvexError(error, "Could not undo the return.")))
                    .finally(() => setUndoing(false));
                }}
              >
                <Undo2 />
                Undo return
              </Button>
            ) : null}
          </>
        ) : state.assetHeld ? (
          <p className="text-muted-foreground">Take it back from its holder before returning it to the lessor.</p>
        ) : (
          <>
            <p className="text-muted-foreground">
              {state.lease
                ? `Covered by ${state.lease.name}. When it goes back, record the return here; the asset becomes Retired.`
                : "When it goes back, record the return here; the asset becomes Retired."}
            </p>
            <Button type="button" variant="outline" className="self-start" onClick={() => setOpen(true)}>
              Return to lessor
            </Button>
          </>
        )}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Return to lessor</DialogTitle>
            <DialogDescription>Records how and when it went back, and retires the asset. You can undo it.</DialogDescription>
          </DialogHeader>
          {open ? <ReturnForm assetId={assetId} lessor={state.lease?.vendor ?? ""} onDone={() => setOpen(false)} /> : null}
        </DialogContent>
      </Dialog>
    </Section>
  );
}

function ReturnForm({ assetId, lessor: initialLessor, onDone }: { assetId: Id<"assets">; lessor: string; onDone: () => void }) {
  const returnToLessor = useMutation(api.leaseReturns.returnToLessor);
  const [day, setDay] = useState(todayDay);
  const [lessor, setLessor] = useState(initialLessor);
  const [wipe, setWipe] = useState<WipeMethod>("nist_purge");
  const [wipeRef, setWipeRef] = useState("");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);

  function save() {
    setPending(true);
    void returnToLessor({
      assetId,
      returnedDay: day,
      wipeMethod: wipe,
      ...(lessor.trim() ? { lessor: lessor.trim() } : {}),
      ...(wipeRef.trim() ? { wipeCertificateRef: wipeRef.trim() } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    })
      .then(() => {
        toast.success("Return recorded. The asset is now Retired.");
        onDone();
      })
      .catch((error: unknown) => {
        toast.error(readConvexError(error, "Could not record the return."));
        setPending(false);
      });
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="return-day">Returned on</FieldLabel>
          <Input id="return-day" type="date" value={day} onChange={(event) => setDay(event.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="return-lessor">Returned to</FieldLabel>
          <Input id="return-lessor" value={lessor} onChange={(event) => setLessor(event.target.value)} placeholder="Lessor" />
        </Field>
        <Field>
          <FieldLabel htmlFor="return-wipe">Data wipe</FieldLabel>
          <OptionSelect
            id="return-wipe"
            value={wipe}
            onValueChange={(value) => setWipe(value as WipeMethod)}
            options={WIPE_METHODS.filter((value) => value !== "physical").map((value) => ({ value, label: WIPE_METHOD_LABELS[value] }))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="return-wipe-ref">Wipe certificate number</FieldLabel>
          <Input id="return-wipe-ref" value={wipeRef} onChange={(event) => setWipeRef(event.target.value)} />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="return-notes">Notes</FieldLabel>
        <Textarea
          id="return-notes"
          rows={3}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Return authorization, courier, tracking number"
        />
        {wipe === "none" ? <FieldDescription>Say why the device went back without a data wipe.</FieldDescription> : null}
      </Field>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending || !day}>
          Record return
        </Button>
      </div>
    </form>
  );
}
