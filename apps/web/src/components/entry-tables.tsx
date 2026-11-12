import type { Id } from "@itam/convex/dataModel";
import { formatMinor, formatMinutes, tripRoute, type DistanceUnit, type EntryStatus } from "@itam/shared";
import { useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { TableSkeleton } from "~/components/loading";
import { TableFrame, TableMessage, clickableRow } from "~/components/page-kit";
import { EntryStatusBadge, formatDay, formatDistance } from "~/components/projects-kit";
import { Checkbox } from "~/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";

export type TripRow = {
  id: Id<"mileageTrips">;
  day: string;
  driverName: string;
  projectName: string | null;
  vehicleName: string | null;
  from: string | null;
  stops?: { name: string }[];
  to: string | null;
  distance: number;
  unit: DistanceUnit;
  roundTrip: boolean;
  purpose: string;
  reimbursementMinor: number | null;
  currency: string | null;
  expenseMinor: number | null;
  expenseCurrency: string | null;
  status: EntryStatus;
  rejectReason: string | null;
};

export function TripTable({
  trips,
  showDriver,
  showProject = true,
  empty,
  selected,
  onToggle,
}: {
  trips: TripRow[] | undefined;
  showDriver?: boolean;
  showProject?: boolean;
  empty: ReactNode;
  selected?: Set<string>;
  onToggle?: (id: Id<"mileageTrips">, on: boolean) => void;
}) {
  const navigate = useNavigate();
  const columns = 5 + (showDriver ? 1 : 0) + (showProject ? 1 : 0) + (onToggle ? 1 : 0);
  return (
    <TableFrame>
      <Table>
        <TableHeader>
          <TableRow>
            {onToggle ? <TableHead className="w-8" /> : null}
            <TableHead>Date</TableHead>
            {showDriver ? <TableHead>Driver</TableHead> : null}
            <TableHead>Trip</TableHead>
            {showProject ? <TableHead className="hidden lg:table-cell">Project</TableHead> : null}
            <TableHead className="text-right">Distance</TableHead>
            <TableHead className="hidden sm:table-cell text-right">Amount</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {trips === undefined ? (
            <TableSkeleton colSpan={columns} label="Loading trips…" />
          ) : trips.length === 0 ? (
            <TableMessage colSpan={columns}>{empty}</TableMessage>
          ) : (
            trips.map((trip) => (
              <TableRow key={trip.id} {...clickableRow(() => void navigate({ to: "/mileage/$tripId", params: { tripId: trip.id } }))}>
                {onToggle ? (
                  <TableCell onClick={(event) => event.stopPropagation()}>
                    <Checkbox
                      aria-label={`Select trip on ${trip.day}`}
                      checked={selected?.has(trip.id) ?? false}
                      onCheckedChange={(value) => onToggle(trip.id, value === true)}
                    />
                  </TableCell>
                ) : null}
                <TableCell className="whitespace-nowrap">{formatDay(trip.day)}</TableCell>
                {showDriver ? <TableCell>{trip.driverName}</TableCell> : null}
                <TableCell>
                  <div className="font-medium">{trip.purpose}</div>
                  <div className="text-xs text-muted-foreground">
                    {[tripRoute(trip.from, trip.stops, trip.to), trip.vehicleName].filter(Boolean).join(" · ")}
                    {trip.rejectReason && trip.status === "rejected" ? ` · Rejected: ${trip.rejectReason}` : ""}
                  </div>
                </TableCell>
                {showProject ? <TableCell className="hidden lg:table-cell">{trip.projectName ?? "—"}</TableCell> : null}
                <TableCell className="text-right tabular-nums whitespace-nowrap">
                  {formatDistance(trip.distance, trip.unit)}
                  {trip.roundTrip ? <div className="text-xs text-muted-foreground">Round trip</div> : null}
                </TableCell>
                <TableCell className="hidden text-right tabular-nums sm:table-cell">
                  {trip.reimbursementMinor !== null && trip.currency ? formatMinor(trip.reimbursementMinor, trip.currency) : <span className="text-muted-foreground">No rate</span>}
                  {trip.expenseMinor && trip.expenseCurrency ? (
                    <div className="text-xs text-muted-foreground">+ {formatMinor(trip.expenseMinor, trip.expenseCurrency)}</div>
                  ) : null}
                </TableCell>
                <TableCell>
                  <EntryStatusBadge status={trip.status} />
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </TableFrame>
  );
}

export type TimeRow = {
  id: Id<"timeEntries">;
  day: string;
  personName: string;
  projectName: string | null;
  taskTitle: string | null;
  minutes: number;
  billable: boolean;
  notes: string | null;
  costMinor: number | null;
  currency: string | null;
  status: EntryStatus;
  rejectReason: string | null;
  editable: boolean;
};

export function TimeTable({
  entries,
  showPerson,
  showProject = true,
  empty,
  selected,
  onToggle,
  onOpen,
}: {
  entries: TimeRow[] | undefined;
  showPerson?: boolean;
  showProject?: boolean;
  empty: ReactNode;
  selected?: Set<string>;
  onToggle?: (id: Id<"timeEntries">, on: boolean) => void;
  onOpen?: (id: Id<"timeEntries">) => void;
}) {
  const columns = 4 + (showPerson ? 1 : 0) + (showProject ? 1 : 0) + (onToggle ? 1 : 0);
  return (
    <TableFrame>
      <Table>
        <TableHeader>
          <TableRow>
            {onToggle ? <TableHead className="w-8" /> : null}
            <TableHead>Date</TableHead>
            {showPerson ? <TableHead>Person</TableHead> : null}
            {showProject ? <TableHead>Project</TableHead> : null}
            <TableHead className="text-right">Hours</TableHead>
            <TableHead className="hidden sm:table-cell text-right">Cost</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries === undefined ? (
            <TableSkeleton colSpan={columns} label="Loading time…" />
          ) : entries.length === 0 ? (
            <TableMessage colSpan={columns}>{empty}</TableMessage>
          ) : (
            entries.map((entry) => (
              <TableRow key={entry.id} {...(onOpen && entry.editable ? clickableRow(() => onOpen(entry.id)) : {})}>
                {onToggle ? (
                  <TableCell onClick={(event) => event.stopPropagation()}>
                    <Checkbox
                      aria-label={`Select time on ${entry.day}`}
                      checked={selected?.has(entry.id) ?? false}
                      onCheckedChange={(value) => onToggle(entry.id, value === true)}
                    />
                  </TableCell>
                ) : null}
                <TableCell className="whitespace-nowrap">{formatDay(entry.day)}</TableCell>
                {showPerson ? <TableCell>{entry.personName}</TableCell> : null}
                {showProject ? (
                  <TableCell>
                    <div>{entry.projectName ?? "—"}</div>
                    <div className="text-xs text-muted-foreground">
                      {[entry.taskTitle, entry.notes].filter(Boolean).join(" · ")}
                      {entry.rejectReason && entry.status === "rejected" ? ` · Rejected: ${entry.rejectReason}` : ""}
                    </div>
                  </TableCell>
                ) : null}
                <TableCell className="text-right tabular-nums">
                  {formatMinutes(entry.minutes)}
                  {entry.billable ? <div className="text-xs text-muted-foreground">Billable</div> : null}
                </TableCell>
                <TableCell className="hidden text-right tabular-nums sm:table-cell">
                  {entry.costMinor !== null && entry.currency ? formatMinor(entry.costMinor, entry.currency) : "—"}
                </TableCell>
                <TableCell>
                  <EntryStatusBadge status={entry.status} />
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </TableFrame>
  );
}
