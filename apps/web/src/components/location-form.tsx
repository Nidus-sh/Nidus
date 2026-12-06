import { api } from "@itam/convex/api";
import {
  LOCATION_ADDRESS_MAX,
  LOCATION_KIND_LABEL_MAX,
  LOCATION_KIND_LABELS,
  LOCATION_KINDS,
  cleanExtraFields,
  readConvexError,
  type ExtraField,
  type LocationKind,
} from "@itam/shared";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { ExtraFieldsEditor } from "~/components/extra-fields-editor";
import { OptionSelect } from "~/components/option-select";
import { Button } from "~/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import type { LocationRow } from "~/lib/location-tree";

type TreeRow = LocationRow & { depth: number; trail: string[] };

/**
 * Creates a location, or edits one when `location` is set. Picking "Other"
 * as the kind asks what it is (e.g. Cabinet, Cage), and custom fields say
 * exactly where it is (e.g. Floor: 3, Door: next to the elevator).
 */
export function LocationForm({
  locations,
  location,
  onSaved,
  onCancel,
}: {
  locations: TreeRow[];
  location?: TreeRow;
  onSaved: (locationId: string) => void;
  onCancel?: () => void;
}) {
  const create = useMutation(api.locations.create);
  const update = useMutation(api.locations.update);
  const [name, setName] = useState(location?.name ?? "");
  const [code, setCode] = useState(location?.code ?? "");
  const [parentId, setParentId] = useState(location?.parentId ?? "");
  const [kind, setKind] = useState<LocationKind>(location?.kind ?? "room");
  const [kindLabel, setKindLabel] = useState(location?.kindLabel ?? "");
  const [extra, setExtra] = useState<ExtraField[]>(location?.extraFields ?? []);
  const [address, setAddress] = useState(location?.address ?? "");
  const [busy, setBusy] = useState(false);
  const editing = Boolean(location);

  // A location cannot move under itself or anything inside it.
  const parents = location
    ? locations.filter((row) => row.id !== location.id && !row.path.startsWith(`${location.path}/`))
    : locations;

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const extraFields = cleanExtraFields(extra);
        if (!extraFields.ok) {
          toast.error(extraFields.error);
          return;
        }
        const shared = {
          name,
          kind,
          kindLabel: kind === "other" ? kindLabel.trim() : "",
          extraFields: extraFields.values,
          address: address.trim(),
          ...(code.trim() ? { code } : {}),
          ...(parentId ? { parentId: parentId as never } : {}),
        };
        setBusy(true);
        const saving = location
          ? update({ locationId: location.id as never, ...shared }).then(() => location.id)
          : create(shared).then((result) => result.locationId as string);
        void saving
          .then((id) => {
            toast.success(editing ? "Location saved" : "Location created");
            onSaved(id);
          })
          .catch((error: unknown) =>
            toast.error(readConvexError(error, editing ? "Could not save the location." : "Could not create the location.")),
          )
          .finally(() => setBusy(false));
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
        <Field>
          <FieldLabel htmlFor="location-name">Name</FieldLabel>
          <Input id="location-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} />
        </Field>
        <Field>
          <FieldLabel htmlFor="location-code">Code</FieldLabel>
          <Input
            id="location-code"
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            placeholder="CHI-4A"
          />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="location-kind">Kind</FieldLabel>
          <OptionSelect
            id="location-kind"
            value={kind}
            onValueChange={(value) => setKind(value as LocationKind)}
            options={LOCATION_KINDS.map((value) => ({ value, label: LOCATION_KIND_LABELS[value] }))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="location-parent">Inside</FieldLabel>
          <OptionSelect
            id="location-parent"
            value={parentId}
            onValueChange={setParentId}
            placeholder="Top level"
            options={[
              { value: "", label: "Top level" },
              ...parents.map((row) => ({
                value: row.id,
                label: [...row.trail, row.name].join(" / "),
              })),
            ]}
          />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="location-address">Address (optional)</FieldLabel>
        <Input
          id="location-address"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="200 W Madison St, Chicago, IL 60606"
          maxLength={LOCATION_ADDRESS_MAX}
          autoComplete="street-address"
        />
        <FieldDescription>The street address. Mileage trips to this location use it to work out the driving distance.</FieldDescription>
      </Field>
      {kind === "other" ? (
        <Field>
          <FieldLabel htmlFor="location-kind-label">What kind of place is it?</FieldLabel>
          <Input
            id="location-kind-label"
            value={kindLabel}
            onChange={(event) => setKindLabel(event.target.value)}
            placeholder="Cabinet, cage, closet, vehicle…"
            maxLength={LOCATION_KIND_LABEL_MAX}
            autoComplete="off"
          />
          <FieldDescription>Shown instead of “Other”. Leave blank to keep “Other”.</FieldDescription>
        </Field>
      ) : null}
      <div className="flex flex-col gap-2">
        <div>
          <span className="text-sm font-medium">Custom fields</span>
          <p className="text-sm text-muted-foreground">Say exactly where it is, or anything else people need to find it.</p>
        </div>
        <ExtraFieldsEditor
          idPrefix="location-extra"
          value={extra}
          onChange={setExtra}
          namePlaceholder="Name, e.g. Floor"
          valuePlaceholder="Value, e.g. 3, next to the elevator"
        />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : editing ? "Save changes" : "Create location"}
        </Button>
      </div>
    </form>
  );
}
