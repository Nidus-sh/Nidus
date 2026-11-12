import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { readConvexError, type DistanceUnit, type VehicleOwnership } from "@itam/shared";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { OptionSelect } from "~/components/option-select";
import { PersonPicker, type PickedPerson } from "~/components/person-picker";
import { Button } from "~/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";

export type VehicleDraft = {
  vehicleId?: Id<"vehicles">;
  name: string;
  plate: string;
  make: string;
  model: string;
  year: string;
  ownership: VehicleOwnership;
  driver: PickedPerson | null;
  odometer: string;
  unit: DistanceUnit;
  serviceIntervalDistance: string;
  serviceIntervalMonths: string;
  lastServiceOdometer: string;
  lastServiceDay: string;
  notes: string;
};

export function emptyVehicle(unit: DistanceUnit, canManage: boolean): VehicleDraft {
  return {
    name: "",
    plate: "",
    make: "",
    model: "",
    year: "",
    ownership: canManage ? "company" : "personal",
    driver: null,
    odometer: "",
    unit,
    serviceIntervalDistance: "",
    serviceIntervalMonths: "",
    lastServiceOdometer: "",
    lastServiceDay: "",
    notes: "",
  };
}

function num(text: string) {
  const trimmed = text.trim();
  return trimmed ? Number(trimmed) : undefined;
}

export function VehicleForm({ initial, canManage, onDone }: { initial: VehicleDraft; canManage: boolean; onDone: (id: Id<"vehicles">) => void }) {
  const save = useMutation(api.vehicles.save);
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof VehicleDraft>(key: K, value: VehicleDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const unitLabel = draft.unit === "mi" ? "miles" : "km";

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void save({
          ...(draft.vehicleId ? { vehicleId: draft.vehicleId } : {}),
          name: draft.name,
          ...(draft.plate.trim() ? { plate: draft.plate.trim() } : {}),
          ...(draft.make.trim() ? { make: draft.make.trim() } : {}),
          ...(draft.model.trim() ? { model: draft.model.trim() } : {}),
          ...(num(draft.year) !== undefined ? { year: num(draft.year) } : {}),
          ownership: draft.ownership,
          ...(draft.driver?.userId ? { driverUserId: draft.driver.userId } : {}),
          ...(num(draft.odometer) !== undefined ? { odometer: num(draft.odometer) } : {}),
          unit: draft.unit,
          ...(num(draft.serviceIntervalDistance) !== undefined ? { serviceIntervalDistance: num(draft.serviceIntervalDistance) } : {}),
          ...(num(draft.serviceIntervalMonths) !== undefined ? { serviceIntervalMonths: num(draft.serviceIntervalMonths) } : {}),
          ...(num(draft.lastServiceOdometer) !== undefined ? { lastServiceOdometer: num(draft.lastServiceOdometer) } : {}),
          ...(draft.lastServiceDay ? { lastServiceDay: draft.lastServiceDay } : {}),
          ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
        })
          .then((result) => {
            toast.success("Vehicle saved.");
            onDone(result.vehicleId);
          })
          .catch((error: unknown) => toast.error(readConvexError(error, "Could not save the vehicle.")))
          .finally(() => setBusy(false));
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="vehicle-name">Name</FieldLabel>
          <Input id="vehicle-name" required maxLength={80} value={draft.name} onChange={(event) => set("name", event.target.value)} placeholder="Service van 2" />
        </Field>
        <Field>
          <FieldLabel htmlFor="vehicle-plate">Plate (optional)</FieldLabel>
          <Input id="vehicle-plate" maxLength={20} value={draft.plate} onChange={(event) => set("plate", event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="vehicle-make">Make</FieldLabel>
          <Input id="vehicle-make" maxLength={60} value={draft.make} onChange={(event) => set("make", event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="vehicle-model">Model</FieldLabel>
          <Input id="vehicle-model" maxLength={60} value={draft.model} onChange={(event) => set("model", event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="vehicle-year">Year</FieldLabel>
          <Input id="vehicle-year" inputMode="numeric" maxLength={4} value={draft.year} onChange={(event) => set("year", event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="vehicle-ownership">Owned by</FieldLabel>
          <OptionSelect
            id="vehicle-ownership"
            value={draft.ownership}
            disabled={!canManage}
            onValueChange={(value) => set("ownership", value as VehicleOwnership)}
            options={[
              { value: "company", label: "Company" },
              { value: "personal", label: "Personal (driver's own)" },
            ]}
          />
        </Field>
        {canManage ? (
          <Field>
            <FieldLabel htmlFor="vehicle-driver">Usual driver (optional)</FieldLabel>
            <PersonPicker id="vehicle-driver" value={draft.driver} placeholder="Nobody" onChange={(person) => set("driver", person)} />
          </Field>
        ) : null}
        <Field>
          <FieldLabel htmlFor="vehicle-unit">Odometer unit</FieldLabel>
          <OptionSelect
            id="vehicle-unit"
            value={draft.unit}
            onValueChange={(value) => set("unit", value as DistanceUnit)}
            options={[
              { value: "mi", label: "Miles" },
              { value: "km", label: "Kilometers" },
            ]}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="vehicle-odometer">Odometer now</FieldLabel>
          <Input id="vehicle-odometer" inputMode="decimal" value={draft.odometer} onChange={(event) => set("odometer", event.target.value)} />
          <FieldDescription>Trips move it forward on their own.</FieldDescription>
        </Field>
      </div>
      <fieldset className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2">
        <legend className="px-1 text-sm font-medium">Service reminder (optional)</legend>
        <Field>
          <FieldLabel htmlFor="vehicle-svc-distance">Every ({unitLabel})</FieldLabel>
          <Input id="vehicle-svc-distance" inputMode="decimal" value={draft.serviceIntervalDistance} onChange={(event) => set("serviceIntervalDistance", event.target.value)} placeholder="5000" />
        </Field>
        <Field>
          <FieldLabel htmlFor="vehicle-svc-months">Or every (months)</FieldLabel>
          <Input id="vehicle-svc-months" inputMode="numeric" value={draft.serviceIntervalMonths} onChange={(event) => set("serviceIntervalMonths", event.target.value)} placeholder="6" />
        </Field>
        <Field>
          <FieldLabel htmlFor="vehicle-last-odo">Last service odometer</FieldLabel>
          <Input id="vehicle-last-odo" inputMode="decimal" value={draft.lastServiceOdometer} onChange={(event) => set("lastServiceOdometer", event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="vehicle-last-day">Last service date</FieldLabel>
          <Input id="vehicle-last-day" type="date" value={draft.lastServiceDay} onChange={(event) => set("lastServiceDay", event.target.value)} />
        </Field>
      </fieldset>
      <Field>
        <FieldLabel htmlFor="vehicle-notes">Notes (optional)</FieldLabel>
        <Textarea id="vehicle-notes" maxLength={1000} value={draft.notes} onChange={(event) => set("notes", event.target.value)} />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>
          Save vehicle
        </Button>
      </div>
    </form>
  );
}
