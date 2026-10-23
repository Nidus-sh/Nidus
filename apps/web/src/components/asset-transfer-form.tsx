import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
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
    <Card>
      <CardHeader>
        <CardTitle>Transfer</CardTitle>
      </CardHeader>
      <CardContent>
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
            <select
              id="found-at"
              className="h-9 rounded-md border bg-transparent px-3 text-sm"
              value={foundAt}
              onChange={(event) => setFoundAt(event.target.value)}
            >
              <option value="">Unassigned</option>
              {(locations?.locations ?? []).map((location) => (
                <option key={location.id} value={location.id}>
                  {location.path} · {location.name}
                </option>
              ))}
            </select>
          </Field>
          <Field>
            <FieldLabel htmlFor="move-to">Move to</FieldLabel>
            <select
              id="move-to"
              className="h-9 rounded-md border bg-transparent px-3 text-sm"
              value={toLocationId}
              required
              onChange={(event) => setToLocationId(event.target.value)}
            >
              <option value="">Select</option>
              {(locations?.locations ?? []).map((location) => (
                <option key={location.id} value={location.id}>
                  {location.path} · {location.name}
                </option>
              ))}
            </select>
          </Field>
          <Button type="submit" disabled={archived || !toLocationId}>
            Confirm location
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function newKey() {
  return `web-asset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
