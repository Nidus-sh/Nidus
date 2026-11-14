import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { ArrowLeft, Camera, LogIn, LogOut } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PageSkeleton } from "~/components/loading";
import { Page, PageHeader, formatWhen } from "~/components/page-kit";
import { PersonPicker, type PickedPerson } from "~/components/person-picker";
import { ModuleOff } from "~/components/projects-kit";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { useFeature } from "~/lib/features";
import { localInput } from "./loaners";
import { CameraScanner } from "./scan";

export const Route = createFileRoute("/_app/loaners_/desk")({
  head: () => ({ meta: [{ title: "Loaner desk · Nidus" }] }),
  component: DeskPage,
});

function DeskPage() {
  const on = useFeature("loaners");
  if (on === undefined) return <PageSkeleton variant="detail" label="Loading the desk…" />;
  if (!on) return <ModuleOff feature="loaners" />;
  return <Desk />;
}

/**
 * Check-out and check-in for a shared iPad or desk computer: scan or type a
 * loaner's tag, then hand it over or take it back. Large controls on purpose.
 */
function Desk() {
  const [tag, setTag] = useState("");
  const [scanning, setScanning] = useState(false);
  const lookup = useQuery(api.loaners.deskLookup, tag.trim() ? { assetTag: tag.trim() } : "skip");
  const checkOut = useMutation(api.loaners.checkOut);
  const checkIn = useMutation(api.loaners.checkIn);
  const [person, setPerson] = useState<PickedPerson | null>(null);
  const [due, setDue] = useState(localInput(Date.now() + 24 * 3_600_000));
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);

  const reset = () => {
    setTag("");
    setPerson(null);
    setNotes("");
    setDue(localInput(Date.now() + 24 * 3_600_000));
    setPending(false);
  };

  async function run(action: () => Promise<unknown>, done: string) {
    setPending(true);
    try {
      await action();
      toast.success(done);
      reset();
    } catch (caught) {
      toast.error(readConvexError(caught, "That did not work."));
      setPending(false);
    }
  }

  return (
    <Page className="mx-auto w-full max-w-2xl">
      <PageHeader
        eyebrow={
          <Link to="/loaners" className="inline-flex items-center gap-1">
            <ArrowLeft className="size-3" /> Loaners
          </Link>
        }
        title="Loaner desk"
        description="Scan or type a loaner's tag to hand it over or take it back."
      />
      <div className="flex gap-2">
        <Input
          autoFocus
          className="h-14 text-lg"
          value={tag}
          onChange={(event) => setTag(event.target.value)}
          placeholder="Asset tag"
          aria-label="Asset tag"
        />
        <Button type="button" variant="outline" className="h-14" onClick={() => setScanning((value) => !value)}>
          <Camera />
          {scanning ? "Stop" : "Scan"}
        </Button>
      </div>
      {scanning ? (
        <CameraScanner
          onCode={(code) => {
            setTag(code);
            setScanning(false);
          }}
        />
      ) : null}

      {tag.trim() && lookup !== undefined && !lookup.found ? (
        <p className="rounded-lg border p-4 text-sm text-muted-foreground">No loaner with that tag.</p>
      ) : null}

      {lookup?.found ? (
        <div className="flex flex-col gap-4 rounded-lg border p-4">
          <div>
            <p className="font-mono text-sm text-muted-foreground">{lookup.assetTag}</p>
            <p className="text-xl font-semibold">{lookup.name}</p>
          </div>
          {lookup.out ? (
            <>
              <p className="text-sm">
                Checked out to <span className="font-medium">{lookup.out.borrowerName}</span>, due {formatWhen(lookup.out.endAt)}
                {lookup.out.overdue ? <span className="font-medium text-destructive"> (overdue)</span> : null}.
              </p>
              <Field>
                <FieldLabel htmlFor="desk-notes">Condition notes</FieldLabel>
                <Input id="desk-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional" />
              </Field>
              <Button
                type="button"
                size="lg"
                className="h-14 text-lg"
                disabled={pending}
                onClick={() => void run(() => checkIn({ assetId: lookup.assetId, notes: notes.trim() || undefined }), "Checked in.")}
              >
                <LogIn />
                Check in
              </Button>
            </>
          ) : lookup.nextReservation && lookup.nextReservation.startAt <= Date.now() + 3_600_000 ? (
            <>
              <p className="text-sm">
                Reserved for <span className="font-medium">{lookup.nextReservation.borrowerName}</span> until {formatWhen(lookup.nextReservation.endAt)}.
              </p>
              <Button
                type="button"
                size="lg"
                className="h-14 text-lg"
                disabled={pending}
                onClick={() => void run(() => checkOut({ loanId: lookup.nextReservation!.id }), `Handed to ${lookup.nextReservation!.borrowerName}.`)}
              >
                <LogOut />
                Hand over to {lookup.nextReservation.borrowerName}
              </Button>
            </>
          ) : (
            <>
              <Field>
                <FieldLabel htmlFor="desk-person">Who is taking it</FieldLabel>
                <PersonPicker id="desk-person" value={person} onChange={setPerson} />
              </Field>
              <Field>
                <FieldLabel htmlFor="desk-due">Due back</FieldLabel>
                <Input id="desk-due" type="datetime-local" className="h-12" value={due} onChange={(event) => setDue(event.target.value)} />
              </Field>
              {lookup.nextReservation ? (
                <p className="text-xs text-muted-foreground">
                  Next reservation: {lookup.nextReservation.borrowerName} from {formatWhen(lookup.nextReservation.startAt)}.
                </p>
              ) : null}
              <Button
                type="button"
                size="lg"
                className="h-14 text-lg"
                disabled={pending || !person}
                onClick={() =>
                  void run(
                    () =>
                      checkOut({
                        assetId: lookup.assetId,
                        ...(person?.userId ? { userId: person.userId } : { personId: person!.personId! }),
                        endAt: new Date(due).getTime(),
                      }),
                    `Checked out to ${person!.displayName}.`,
                  )
                }
              >
                <LogOut />
                Check out
              </Button>
            </>
          )}
        </div>
      ) : null}
    </Page>
  );
}
