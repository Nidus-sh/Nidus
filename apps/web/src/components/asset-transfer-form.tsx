import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { OptionSelect } from "~/components/option-select";
import { LocationPicker } from "~/components/catalog-pickers";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";

export function AssetTransferForm({
  assetId,
  locationId,
  locationName,
  assigned,
  archived,
}: {
  assetId: string;
  locationId: string | null;
  locationName: string | null;
  assigned: boolean;
  archived: boolean;
}) {
  const locations = useQuery(api.locations.list, {});
  const transfer = useMutation(api.assets.transferLocation);
  const [foundAt, setFoundAt] = useState(locationId ?? "");
  const [toLocationId, setToLocationId] = useState("");
  const idempotencyKey = useRef(newKey());

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-sm font-medium">Transfer</h2>
      </div>
      <div className="rounded-lg border p-4">
        <form
          className="flex flex-col gap-3 text-sm"
          onSubmit={(event) => {
            event.preventDefault();
            void transfer({
              assetId: assetId as never,
              toLocationId: toLocationId as never,
              ...(locationId ? { expectedFromLocationId: locationId as never } : {}),
              ...(foundAt && foundAt !== locationId ? { actualFromLocationId: foundAt as never } : {}),
              idempotencyKey: idempotencyKey.current,
            })
              .then((result) => {
                idempotencyKey.current = newKey();
                setToLocationId("");
                toast.success(
                  result.discrepancyId
                    ? "Location updated. The place it was found is in the discrepancy list."
                    : "Location confirmed.",
                );
              })
              .catch((error: unknown) => toast.error(readConvexError(error, "Transfer failed.")));
          }}
        >
          <p>System location: {locationName ?? "Unassigned"}.</p>
          {assigned ? <p>This asset stays assigned. The transfer only changes its location.</p> : null}
          <Field>
            <FieldLabel htmlFor="found-at">Found at</FieldLabel>
            <OptionSelect
              id="found-at"
              value={foundAt}
              onValueChange={setFoundAt}
              placeholder="Unassigned"
              options={[
                { value: "", label: "Unassigned" },
                ...(locations?.locations ?? []).map((location) => ({
                  value: location.id,
                  label: `${location.path} · ${location.name}`,
                })),
              ]}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="move-to">Move to</FieldLabel>
            <LocationPicker
              id="move-to"
              value={toLocationId}
              onValueChange={setToLocationId}
              placeholder="Select"
              locations={locations?.locations ?? []}
              label={(location) => `${location.path} · ${location.name}`}
            />
          </Field>
          <Button type="submit" disabled={archived || !toLocationId}>
            Confirm location
          </Button>
        </form>
      </div>
    </section>
  );
}

function newKey() {
  return `web-asset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
