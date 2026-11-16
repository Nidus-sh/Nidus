import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import {
  convertDistance,
  DISTANCE_UNIT_LABELS,
  formatMinor,
  formatRate,
  rateOn,
  readConvexError,
  reimbursementMinor,
  roundDistance,
  TRIP_STOPS_MAX,
  tripDistance,
  type DistanceUnit,
} from "@itam/shared";
import { Car, Loader2, Plus, X } from "lucide-react";
import { useAction, useMutation, useQuery } from "convex/react";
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
  /** Places between from and to; `leg` is the distance to reach each one. */
  stops: { name: string; leg: string }[];
  to: string;
  /** Distance of the last leg (last stop → to), when typed per leg. */
  lastLeg: string;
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
    stops: [],
    to: "",
    lastLeg: "",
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
    stops: trip.stops.map((stop, index) => ({ name: stop.name, leg: trip.legDistances?.[index] != null ? String(trip.legDistances[index]) : "" })),
    to: trip.to ?? "",
    lastLeg: trip.legDistances?.[trip.stops.length] != null ? String(trip.legDistances[trip.stops.length]) : "",
    mode: odometer ? "odometer" : "distance",
    distance: odometer || trip.legDistances ? "" : String(trip.roundTrip ? trip.distance / 2 : trip.distance),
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
  // Company locations, also for people without asset or inventory access (#103).
  const places = useQuery(api.mileage.places, {});
  const vehicles = useQuery(api.vehicles.list, config?.vehicles ? {} : "skip");
  const create = useMutation(api.mileage.create);
  const update = useMutation(api.mileage.update);
  const [draft, setDraft] = useState(initial);
  const [expense, setExpense] = useState(() => moneyDraft(initial.expenseMinor, initial.expenseCurrency));
  const [busy, setBusy] = useState(false);
  const routeDistance = useAction(api.mileageRoute.drivingDistance);
  const [calculating, setCalculating] = useState(false);
  /** The distance fields as Apple Maps filled them, to tell approvers when they were not changed (#103). */
  const [calculated, setCalculated] = useState<string[] | null>(null);
  const set = <K extends keyof TripDraft>(key: K, value: TripDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));

  if (config === undefined) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const vehicle = vehicles?.vehicles.find((row) => row.id === draft.vehicleId) ?? null;
  const unit: DistanceUnit = vehicle?.unit ?? config.unit;
  // With stops, distance mode asks for each leg and adds them up.
  const perLeg = draft.mode === "distance" && draft.stops.length > 0;
  const legs = perLeg ? [...draft.stops.map((stop) => number(stop.leg) ?? null), number(draft.lastLeg) ?? null] : undefined;
  const preview = tripDistance({
    distance: draft.mode === "distance" && !perLeg ? number(draft.distance) : undefined,
    odometerStart: draft.mode === "odometer" ? number(draft.odometerStart) : undefined,
    odometerEnd: draft.mode === "odometer" ? number(draft.odometerEnd) : undefined,
    legs,
    roundTrip: draft.roundTrip,
  });
  // The amount the server will save: distance times the rate in force on the trip's day (same helpers as mileage.ts).
  const rate = rateOn(config.rates, unit, draft.day);
  const amount = preview.ok && rate ? reimbursementMinor(preview.total, rate.rateMinor) : null;
  const setStop = (index: number, patch: Partial<TripDraft["stops"][number]>) =>
    setDraft((current) => ({ ...current, stops: current.stops.map((stop, at) => (at === index ? { ...stop, ...patch } : stop)) }));
  const locationByName = new Map((places?.places ?? []).map((row) => [row.name.toLowerCase(), row.id]));
  const place = (text: string) => {
    const id = locationByName.get(text.trim().toLowerCase());
    return id ? { locationId: id as Id<"locations"> } : text.trim() ? { text: text.trim() } : {};
  };
  const routePlaces = [draft.from, ...draft.stops.map((stop) => stop.name), draft.to];
  const routeReady = routePlaces.every((text) => text.trim());
  const distanceFields = perLeg ? [...draft.stops.map((stop) => stop.leg), draft.lastLeg] : [draft.distance];
  const calculatedUnchanged =
    draft.mode === "distance" && calculated !== null && calculated.join("|") === distanceFields.join("|");

  /** Driving distance for every leg from Apple Maps (#103), into the distance fields. */
  async function calculate() {
    setCalculating(true);
    try {
      const result = await routeDistance({ places: routePlaces.map(place) });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      const text = result.legs.map((value) => String(roundDistance(convertDistance(value, result.unit, unit))));
      if (draft.stops.length > 0) {
        setDraft((current) => ({
          ...current,
          stops: current.stops.map((stop, index) => ({ ...stop, leg: text[index] ?? "" })),
          lastLeg: text[current.stops.length] ?? "",
        }));
      } else {
        set("distance", text[0] ?? "");
      }
      setCalculated(text);
    } catch (error) {
      toast.error(readConvexError(error, "Could not work out the driving distance."));
    } finally {
      setCalculating(false);
    }
  }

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
    if (draft.stops.some((stop) => !stop.name.trim())) {
      toast.error("Name every stop, or remove the empty ones.");
      return;
    }
    const from = place(draft.from);
    const to = place(draft.to);
    const stops = draft.stops.map((stop) => place(stop.name));
    const notes = [draft.notes.trim(), calculatedUnchanged && !draft.notes.includes("Driving distance from Apple Maps.") ? "Driving distance from Apple Maps." : ""].filter(Boolean).join("\n");
    const args = {
      day: draft.day,
      ...(draft.driver?.userId ? { driverUserId: draft.driver.userId } : {}),
      ...(draft.driver?.personId && !draft.driver.userId ? { driverPersonId: draft.driver.personId } : {}),
      ...(draft.projectId ? { projectId: draft.projectId as Id<"projects"> } : {}),
      ...(draft.vehicleId ? { vehicleId: draft.vehicleId as Id<"vehicles"> } : {}),
      ...(from.locationId ? { fromLocationId: from.locationId } : from.text ? { fromText: from.text } : {}),
      ...(to.locationId ? { toLocationId: to.locationId } : to.text ? { toText: to.text } : {}),
      ...(stops.length ? { stops } : {}),
      ...(draft.mode === "odometer"
        ? { odometerStart: number(draft.odometerStart), odometerEnd: number(draft.odometerEnd) }
        : legs
          ? { legDistances: legs as number[] }
          : { distance: number(draft.distance) }),
      roundTrip: draft.roundTrip,
      unit,
      purpose: draft.purpose,
      ...(notes ? { notes } : {}),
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

      <div className="flex flex-col gap-3">
        <Field>
          <FieldLabel htmlFor="trip-from">From</FieldLabel>
          <Input id="trip-from" list="trip-places" value={draft.from} maxLength={200} onChange={(event) => set("from", event.target.value)} placeholder="Office, address, or site" />
        </Field>
        {draft.stops.map((stop, index) => (
          <div key={index} className="flex items-end gap-2">
            <Field className="flex-1">
              <FieldLabel htmlFor={`trip-stop-${index}`}>Stop {index + 1}</FieldLabel>
              <Input
                id={`trip-stop-${index}`}
                list="trip-places"
                value={stop.name}
                maxLength={200}
                onChange={(event) => setStop(index, { name: event.target.value })}
                placeholder="Office, address, or site"
              />
            </Field>
            {perLeg ? (
              <Field className="w-36">
                <FieldLabel htmlFor={`trip-stop-leg-${index}`}>Leg ({DISTANCE_UNIT_LABELS[unit].plural})</FieldLabel>
                <Input id={`trip-stop-leg-${index}`} inputMode="decimal" value={stop.leg} onChange={(event) => setStop(index, { leg: event.target.value })} placeholder="4.2" />
              </Field>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove stop ${index + 1}`}
              onClick={() => setDraft((current) => ({ ...current, stops: current.stops.filter((_, at) => at !== index) }))}
            >
              <X />
            </Button>
          </div>
        ))}
        <div className="flex items-end gap-2">
          <Field className="flex-1">
            <FieldLabel htmlFor="trip-to">To</FieldLabel>
            <Input id="trip-to" list="trip-places" value={draft.to} maxLength={200} onChange={(event) => set("to", event.target.value)} placeholder="Office, address, or site" />
          </Field>
          {perLeg ? (
            <Field className="w-36">
              <FieldLabel htmlFor="trip-last-leg">Leg ({DISTANCE_UNIT_LABELS[unit].plural})</FieldLabel>
              <Input id="trip-last-leg" inputMode="decimal" value={draft.lastLeg} onChange={(event) => set("lastLeg", event.target.value)} placeholder="4.2" />
            </Field>
          ) : null}
          {perLeg ? <span className="size-9 shrink-0" aria-hidden /> : null}
        </div>
        {draft.stops.length < TRIP_STOPS_MAX ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={() => setDraft((current) => ({ ...current, stops: [...current.stops, { name: "", leg: "" }] }))}
          >
            <Plus />
            Add stop
          </Button>
        ) : null}
        <datalist id="trip-places">
          {(places?.places ?? []).map((row) => (
            <option key={row.id} value={row.name}>
              {row.address ?? undefined}
            </option>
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
        {perLeg ? (
          <p className="text-sm text-muted-foreground">With stops, enter the distance of each leg above. They are added up.</p>
        ) : draft.mode === "distance" ? (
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
        {draft.mode === "distance" && config.drivingDistance ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" size="sm" disabled={!routeReady || calculating} onClick={() => void calculate()}>
              {calculating ? <Loader2 className="animate-spin" /> : <Car />}
              Calculate driving distance
            </Button>
            <span className="text-sm text-muted-foreground">
              {calculatedUnchanged
                ? "Driving distance from Apple Maps. Check it before you save."
                : routeReady
                  ? "Apple Maps works out each leg from the places above."
                  : "Fill in every place to calculate the driving distance."}
            </span>
          </div>
        ) : null}
        <SwitchField id="trip-round" label="Round trip (counts the distance twice)" checked={draft.roundTrip} onCheckedChange={(value) => set("roundTrip", value)} />
        <p className="text-sm text-muted-foreground">
          {preview.ok ? `Counts ${formatDistance(preview.total, unit)}.` : perLeg ? "Enter a distance for every leg." : "Enter a distance or both odometer readings."}
        </p>
        <p className="text-sm font-medium tabular-nums" aria-live="polite">
          {amount !== null && rate
            ? `Reimbursement ${formatMinor(amount, rate.currency)} at ${formatRate(rate.rateMinor, rate.currency, unit)}.`
            : preview.ok
              ? "No mileage rate covers this day, so the trip will have no amount."
              : null}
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

