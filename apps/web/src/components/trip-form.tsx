import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { DISTANCE_UNIT_LABELS, readConvexError, tripDistance, type DistanceUnit } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { MoneyFields, moneyDraft, readMoney } from "~/components/money-fields";
import { OptionSelect } from "~/components/option-select";
import { PersonPicker, type PickedPerson } from "~/components/person-picker";
import { ProjectSelect, formatDistance, todayDay } from "~/components/projects-kit";
import { SwitchField } from "~/components/switch-field";
import { Button } from "~/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";

export type TripDraft = {
  tripId?: Id<"mileageTrips">;
  day: string;
  driver: PickedPerson | null;
  projectId: string;
  vehicleId: string;
  from: string;
  to: string;
  mode: "distance" | "odometer";
  distance: string;
  odometerStart: string;
  odometerEnd: string;
  roundTrip: boolean;
  purpose: string;
  notes: string;
  expenseMinor: number | null;
  expenseCurrency: string | null;
};

export function newTripDraft(projectId?: string): TripDraft {
  return {
    day: todayDay(),
    driver: null,
    projectId: projectId ?? "",
    vehicleId: "",
    from: "",
    to: "",
    mode: "distance",
    distance: "",
    odometerStart: "",
    odometerEnd: "",
    roundTrip: false,
    purpose: "",
    notes: "",
    expenseMinor: null,
    expenseCurrency: null,
  };
}

type Trip = NonNullable<ReturnType<typeof useTripQuery>>["trip"];
function useTripQuery(tripId: Id<"mileageTrips">) {
  return useQuery(api.mileage.get, { tripId });
}

export function draftFromTrip(trip: Trip): TripDraft {
  const odometer = trip.odometerStart !== null && trip.odometerEnd !== null;
  return {
    tripId: trip.id,
    day: trip.day,
    driver: {
      key: trip.driverUserId ?? trip.driverPersonId ?? "",
      kind: trip.driverUserId ? "account" : "directory",
      userId: trip.driverUserId,
      personId: trip.driverPersonId,
      displayName: trip.driverName,
    },
    projectId: trip.projectId ?? "",
    vehicleId: trip.vehicleId ?? "",
    from: trip.from ?? "",
    to: trip.to ?? "",
    mode: odometer ? "odometer" : "distance",
    distance: odometer ? "" : String(trip.roundTrip ? trip.distance / 2 : trip.distance),
    odometerStart: trip.odometerStart === null ? "" : String(trip.odometerStart),
    odometerEnd: trip.odometerEnd === null ? "" : String(trip.odometerEnd),
    roundTrip: trip.roundTrip,
    purpose: trip.purpose,
    notes: trip.notes ?? "",
    expenseMinor: trip.expenseMinor,
    expenseCurrency: trip.expenseCurrency,
  };
}

function number(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : Number.NaN;
}

/**
 * Log or edit one trip. Places are typed; a typed name that matches a
 * location is saved as that location.
 */
export function TripForm({ initial, onDone }: { initial: TripDraft; onDone: (tripId: Id<"mileageTrips">) => void }) {
  const config = useQuery(api.mileage.config, {});
  const access = useQuery(api.authz.getMyAccess, {});
  const canReadLocations = access?.permissions.some((p) => p === "assets.read" || p === "inventory.read") ?? false;
  const locations = useQuery(api.locations.list, canReadLocations ? {} : "skip");
  const vehicles = useQuery(api.vehicles.list, config?.vehicles ? {} : "skip");
  const create = useMutation(api.mileage.create);
  const update = useMutation(api.mileage.update);
  const [draft, setDraft] = useState(initial);
  const [expense, setExpense] = useState(() => moneyDraft(initial.expenseMinor, initial.expenseCurrency));
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof TripDraft>(key: K, value: TripDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));

  if (config === undefined) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const vehicle = vehicles?.vehicles.find((row) => row.id === draft.vehicleId) ?? null;
  const unit: DistanceUnit = vehicle?.unit ?? config.unit;
  const preview = tripDistance({
    distance: draft.mode === "distance" ? number(draft.distance) : undefined,
    odometerStart: draft.mode === "odometer" ? number(draft.odometerStart) : undefined,
    odometerEnd: draft.mode === "odometer" ? number(draft.odometerEnd) : undefined,
    roundTrip: draft.roundTrip,
  });
  const locationByName = new Map((locations?.locations ?? []).map((row) => [row.name.toLowerCase(), row.id]));
  const place = (text: string) => {
    const id = locationByName.get(text.trim().toLowerCase());
    return id ? { locationId: id as Id<"locations"> } : text.trim() ? { text: text.trim() } : {};
  };

  async function save(submit: boolean) {
    if (!preview.ok) {
      toast.error(preview.error);
      return;
    }
    const money = readMoney(expense, "Tolls and parking");
    if (!money.ok) {
      toast.error(money.error);
      return;
    }
    const from = place(draft.from);
    const to = place(draft.to);
    const args = {
      day: draft.day,
      ...(draft.driver?.userId ? { driverUserId: draft.driver.userId } : {}),
      ...(draft.driver?.personId && !draft.driver.userId ? { driverPersonId: draft.driver.personId } : {}),
      ...(draft.projectId ? { projectId: draft.projectId as Id<"projects"> } : {}),
      ...(draft.vehicleId ? { vehicleId: draft.vehicleId as Id<"vehicles"> } : {}),
      ...(from.locationId ? { fromLocationId: from.locationId } : from.text ? { fromText: from.text } : {}),
      ...(to.locationId ? { toLocationId: to.locationId } : to.text ? { toText: to.text } : {}),
      ...(draft.mode === "distance"
        ? { distance: number(draft.distance) }
        : { odometerStart: number(draft.odometerStart), odometerEnd: number(draft.odometerEnd) }),
      roundTrip: draft.roundTrip,
      unit,
      purpose: draft.purpose,
      ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
      ...(money.value && money.value.minor > 0 ? { expenseMinor: money.value.minor, expenseCurrency: money.value.currency } : {}),
      submit,
    };
    setBusy(true);
    try {
      const result = draft.tripId ? await update({ tripId: draft.tripId, ...args }) : await create(args);
      if (result.warning) toast.warning(result.warning);
      if (result.rateMissing) toast.message("No mileage rate covers this day, so the trip has no amount yet.");
      toast.success(draft.tripId ? "Trip saved." : submit ? "Trip logged and submitted." : "Trip logged.");
      onDone(result.tripId);
    } catch (error) {
      toast.error(readConvexError(error, "Could not save the trip."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save(false);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="trip-day">Date</FieldLabel>
          <Input id="trip-day" type="date" required value={draft.day} onChange={(event) => set("day", event.target.value)} />
        </Field>
        {config.canManage ? (
          <Field>
            <FieldLabel htmlFor="trip-driver">Driver</FieldLabel>
            <PersonPicker
              id="trip-driver"
              value={draft.driver}
              placeholder={config.me.name}
              onChange={(person) => set("driver", person)}
            />
          </Field>
        ) : null}
        {config.projects ? (
          <Field>
            <FieldLabel htmlFor="trip-project">Project{config.entriesNeedProject ? "" : " (optional)"}</FieldLabel>
            <ProjectSelect
              id="trip-project"
              value={draft.projectId}
              onValueChange={(value) => set("projectId", value)}
              required={config.entriesNeedProject}
              includeProjectId={(initial.projectId || null) as Id<"projects"> | null}
            />
          </Field>
        ) : null}
        {config.vehicles ? (
          <Field>
            <FieldLabel htmlFor="trip-vehicle">Vehicle (optional)</FieldLabel>
            <OptionSelect
              id="trip-vehicle"
              value={draft.vehicleId}
              onValueChange={(value) => {
                set("vehicleId", value);
                const picked = vehicles?.vehicles.find((row) => row.id === value);
                if (picked?.odometer != null && !draft.odometerStart) {
                  setDraft((current) => ({ ...current, vehicleId: value, mode: "odometer", odometerStart: String(picked.odometer) }));
                }
              }}
              options={[
                { value: "", label: "No vehicle" },
                ...(vehicles?.vehicles ?? []).filter((row) => !row.isArchived).map((row) => ({ value: row.id, label: row.plate ? `${row.name} · ${row.plate}` : row.name })),
              ]}
            />
            {vehicle?.odometer != null ? <FieldDescription>Last reading {formatDistance(vehicle.odometer, vehicle.unit)}.</FieldDescription> : null}
          </Field>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="trip-from">From</FieldLabel>
          <Input id="trip-from" list="trip-places" value={draft.from} maxLength={200} onChange={(event) => set("from", event.target.value)} placeholder="Office, address, or site" />
        </Field>
        <Field>
          <FieldLabel htmlFor="trip-to">To</FieldLabel>
          <Input id="trip-to" list="trip-places" value={draft.to} maxLength={200} onChange={(event) => set("to", event.target.value)} placeholder="Office, address, or site" />
        </Field>
        <datalist id="trip-places">
          {(locations?.locations ?? []).map((row) => (
            <option key={row.id} value={row.name} />
          ))}
        </datalist>
      </div>

      <div className="flex flex-col gap-3">
        <ToggleGroup
          type="single"
          variant="outline"
          value={draft.mode}
          onValueChange={(value) => value && set("mode", value as TripDraft["mode"])}
          className="w-fit"
        >
          <ToggleGroupItem value="distance">Distance</ToggleGroupItem>
          <ToggleGroupItem value="odometer">Odometer</ToggleGroupItem>
        </ToggleGroup>
        {draft.mode === "distance" ? (
          <Field>
            <FieldLabel htmlFor="trip-distance">Distance one way ({DISTANCE_UNIT_LABELS[unit].plural})</FieldLabel>
            <Input id="trip-distance" inputMode="decimal" value={draft.distance} onChange={(event) => set("distance", event.target.value)} placeholder="12.5" />
          </Field>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="trip-odo-start">Odometer start</FieldLabel>
              <Input id="trip-odo-start" inputMode="decimal" value={draft.odometerStart} onChange={(event) => set("odometerStart", event.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="trip-odo-end">Odometer end</FieldLabel>
              <Input id="trip-odo-end" inputMode="decimal" value={draft.odometerEnd} onChange={(event) => set("odometerEnd", event.target.value)} />
            </Field>
          </div>
        )}
        <SwitchField id="trip-round" label="Round trip (counts the distance twice)" checked={draft.roundTrip} onCheckedChange={(value) => set("roundTrip", value)} />
        <p className="text-sm text-muted-foreground">
          {preview.ok ? `Counts ${formatDistance(preview.total, unit)}.` : "Enter a distance or both odometer readings."}
        </p>
      </div>

      <Field>
        <FieldLabel htmlFor="trip-purpose">Purpose</FieldLabel>
        <Input id="trip-purpose" required maxLength={200} value={draft.purpose} onChange={(event) => set("purpose", event.target.value)} placeholder="Install printers at the branch" />
      </Field>
      <MoneyFields id="trip-expense" label="Tolls and parking (optional)" value={expense} onChange={setExpense} placeholder="0.00" />
      <Field>
        <FieldLabel htmlFor="trip-notes">Notes (optional)</FieldLabel>
        <Textarea id="trip-notes" maxLength={1000} value={draft.notes} onChange={(event) => set("notes", event.target.value)} />
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        {config.approvals ? (
          <>
            <Button type="submit" variant="outline" disabled={busy}>
              Save draft
            </Button>
            <Button type="button" disabled={busy} onClick={() => void save(true)}>
              Save and submit
            </Button>
          </>
        ) : (
          <Button type="submit" disabled={busy}>
            Save trip
          </Button>
        )}
      </div>
    </form>
  );
}

