import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { LOAN_STATUS_LABELS, readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { CalendarPlus, MonitorSmartphone, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ItemSearchPicker } from "~/components/item-search-picker";
import { PageSkeleton, TableSkeleton } from "~/components/loading";
import { Page, PageHeader, Section, TableFrame, TableMessage, formatWhen } from "~/components/page-kit";
import { PersonPicker, type PickedPerson } from "~/components/person-picker";
import { ModuleOff } from "~/components/projects-kit";
import { ToneBadge, type Tone } from "~/components/status-badges";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { useFeature } from "~/lib/features";

export const Route = createFileRoute("/_app/loaners")({
  head: () => ({ meta: [{ title: "Loaners · Nidus" }] }),
  component: LoanersPage,
});

function LoanersPage() {
  const on = useFeature("loaners");
  if (on === undefined) return <PageSkeleton variant="list" label="Loading loaners…" />;
  if (!on) return <ModuleOff feature="loaners" />;
  return <Pool />;
}

const STATE_TONES: Record<string, Tone> = { available: "good", reserved: "info", checked_out: "warn", overdue: "bad" };
const STATE_LABELS: Record<string, string> = { available: "Available", reserved: "Reserved now", checked_out: "Checked out", overdue: "Overdue" };

/** `datetime-local` value for a timestamp, in local time. */
export function localInput(ms: number) {
  const date = new Date(ms);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function Pool() {
  const data = useQuery(api.loaners.pool, {});
  const mine = useQuery(api.loaners.mine, {});
  const cancel = useMutation(api.loaners.cancel);
  const addToPool = useMutation(api.loaners.addToPool);
  const [reserving, setReserving] = useState<{ assetId: Id<"assets">; assetTag: string } | null>(null);

  return (
    <Page>
      <PageHeader
        title="Loaners"
        description="Spare devices people can borrow. Reserve one for when you need it; IT hands it over and checks it back in at the desk."
        actions={
          data?.canRunDesk ? (
            <Button asChild variant="outline">
              <Link to="/loaners/desk">
                <MonitorSmartphone />
                Desk mode
              </Link>
            </Button>
          ) : null
        }
      />
      {mine && mine.loans.length > 0 ? (
        <Section title="Your reservations and loans">
          <ul className="flex flex-col divide-y rounded-lg border text-sm">
            {mine.loans.map((loan) => (
              <li key={loan.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span>
                  <span className="font-mono">{loan.assetTag}</span> {loan.assetName} · {formatWhen(loan.startAt)} to {formatWhen(loan.endAt)}
                </span>
                <span className="flex items-center gap-2">
                  <ToneBadge tone={loan.overdue ? "bad" : loan.status === "checked_out" ? "warn" : "info"}>
                    {loan.overdue ? "Overdue" : LOAN_STATUS_LABELS[loan.status]}
                  </ToneBadge>
                  {loan.status === "reserved" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void cancel({ loanId: loan.id })
                          .then(() => toast.success("Reservation cancelled."))
                          .catch((caught: unknown) => toast.error(readConvexError(caught, "Could not cancel it.")))
                      }
                    >
                      Cancel
                    </Button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      <Section
        title="Loaner pool"
        actions={
          data?.canManagePool ? (
            <ItemSearchPicker
              kind="asset"
              selected={null}
              excludeIds={(data?.loaners ?? []).map((row) => row.assetId)}
              placeholder="Add a loaner"
              ariaLabel="Add an asset to the loaner pool"
              onPick={(hit) =>
                void addToPool({ assetId: hit.id as Id<"assets"> })
                  .then(() => toast.success(`${hit.code} is now a loaner.`))
                  .catch((caught: unknown) => toast.error(readConvexError(caught, "Could not add it.")))
              }
            />
          ) : null
        }
      >
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Loaner</TableHead>
                <TableHead>Now</TableHead>
                <TableHead className="hidden md:table-cell">Next reservation</TableHead>
                <TableHead className="w-32" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data === undefined ? (
                <TableSkeleton colSpan={4} label="Loading loaners…" />
              ) : data.loaners.length === 0 ? (
                <TableMessage colSpan={4}>No loaners yet.{data.canManagePool ? " Add an asset to the pool." : ""}</TableMessage>
              ) : (
                data.loaners.map((loaner) => (
                  <TableRow key={loaner.assetId}>
                    <TableCell>
                      <Link to="/assets/$assetId" params={{ assetId: loaner.assetId }} className="font-mono text-primary hover:underline">
                        {loaner.assetTag}
                      </Link>
                      <div className="text-sm">{loaner.name}</div>
                      {loaner.notes ? <div className="text-xs text-muted-foreground">{loaner.notes}</div> : null}
                    </TableCell>
                    <TableCell>
                      <ToneBadge tone={STATE_TONES[loaner.state]}>{STATE_LABELS[loaner.state]}</ToneBadge>
                      {loaner.current ? (
                        <div className="text-xs text-muted-foreground">
                          {loaner.current.borrowerName} · due {formatWhen(loaner.current.endAt)}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="hidden md:table-cell text-sm">
                      {loaner.upcoming[0] ? `${loaner.upcoming[0].borrowerName} · ${formatWhen(loaner.upcoming[0].startAt)}` : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button type="button" size="sm" variant="outline" onClick={() => setReserving({ assetId: loaner.assetId, assetTag: loaner.assetTag })}>
                        <CalendarPlus />
                        Reserve
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableFrame>
      </Section>
      <Dialog open={reserving !== null} onOpenChange={(open) => !open && setReserving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reserve {reserving?.assetTag}</DialogTitle>
            <DialogDescription>Pick it up at the IT desk when your time starts.</DialogDescription>
          </DialogHeader>
          {reserving ? <ReserveForm assetId={reserving.assetId} forOthers={data?.canRunDesk ?? false} onDone={() => setReserving(null)} /> : null}
        </DialogContent>
      </Dialog>
    </Page>
  );
}

function ReserveForm({ assetId, forOthers, onDone }: { assetId: Id<"assets">; forOthers: boolean; onDone: () => void }) {
  const reserve = useMutation(api.loaners.reserve);
  const now = Date.now();
  const [start, setStart] = useState(localInput(now + 3_600_000));
  const [end, setEnd] = useState(localInput(now + 25 * 3_600_000));
  const [person, setPerson] = useState<PickedPerson | null>(null);
  const [purpose, setPurpose] = useState("");
  const [pending, setPending] = useState(false);

  async function save() {
    setPending(true);
    try {
      await reserve({
        assetId,
        startAt: new Date(start).getTime(),
        endAt: new Date(end).getTime(),
        ...(person?.userId ? { userId: person.userId } : person?.personId ? { personId: person.personId } : {}),
        purpose: purpose.trim() || undefined,
      });
      toast.success("Reserved.");
      onDone();
    } catch (caught) {
      toast.error(readConvexError(caught, "Could not reserve it."));
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="reserve-start">From</FieldLabel>
          <Input id="reserve-start" type="datetime-local" value={start} onChange={(event) => setStart(event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="reserve-end">Until</FieldLabel>
          <Input id="reserve-end" type="datetime-local" value={end} onChange={(event) => setEnd(event.target.value)} />
        </Field>
      </div>
      {forOthers ? (
        <Field>
          <FieldLabel htmlFor="reserve-person">For</FieldLabel>
          <PersonPicker id="reserve-person" value={person} onChange={setPerson} placeholder="Yourself" />
          <FieldDescription>Leave empty to reserve it for yourself.</FieldDescription>
        </Field>
      ) : null}
      <Field>
        <FieldLabel htmlFor="reserve-purpose">What for</FieldLabel>
        <Input id="reserve-purpose" value={purpose} onChange={(event) => setPurpose(event.target.value)} placeholder="Optional" />
      </Field>
      <div className="flex justify-end">
        <Button type="button" disabled={pending} onClick={() => void save()}>
          <Plus />
          Reserve
        </Button>
      </div>
    </div>
  );
}
