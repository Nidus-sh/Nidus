import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { useMutation } from "convex/react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { OptionSelect } from "~/components/option-select";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

type StockChoice = { id: string; sku: string; name: string };
type LocationChoice = { id: string; name: string; path: string };

export function StockTransferForm({
  items,
  locations,
  embedded = false,
}: {
  items: StockChoice[];
  locations: LocationChoice[];
  /** Inside a dialog that already has a title: no border or heading. */
  embedded?: boolean;
}) {
  const confirm = useMutation(api.stock.confirmTransfer);
  const [stockItemId, setStockItemId] = useState("");
  const [fromLocationId, setFromLocationId] = useState("");
  const [toLocationId, setToLocationId] = useState("");
  const [expectedQuantity, setExpectedQuantity] = useState("1");
  const [actualQuantity, setActualQuantity] = useState("1");
  const idempotencyKey = useRef(newKey());

  return (
    <form
      className={embedded ? "flex flex-col gap-3" : "flex flex-col gap-3 rounded-md border p-4"}
      onSubmit={(event) => {
        event.preventDefault();
        void confirm({
          stockItemId: stockItemId as never,
          fromLocationId: fromLocationId as never,
          toLocationId: toLocationId as never,
          expectedQuantity: Number(expectedQuantity),
          actualQuantity: Number(actualQuantity),
          idempotencyKey: idempotencyKey.current,
        })
          .then((result) => {
            idempotencyKey.current = newKey();
            if (!result.applied) {
              toast.success("On-hand was not changed. The shortfall is in the discrepancy list.");
              return;
            }
            toast.success(
              result.discrepancyId
                ? "Transfer recorded. The quantity difference is in the discrepancy list."
                : "Transfer confirmed.",
            );
          })
          .catch((error: unknown) => toast.error(readConvexError(error, "Transfer failed.")));
      }}
    >
      {embedded ? null : (
        <div>
          <h2 className="text-sm font-medium">Confirm a stock transfer</h2>
          <p className="text-sm text-muted-foreground">
            The confirmed quantity is what moves. A difference from the expected quantity is saved and is not dropped.
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <Field>
          <FieldLabel htmlFor="xfer-sku">SKU</FieldLabel>
          <OptionSelect
            id="xfer-sku"
            value={stockItemId}
            onValueChange={setStockItemId}
            options={items.map((item) => ({ value: item.id, label: `${item.sku} · ${item.name}` }))}
          />
        </Field>
        <LocationField id="xfer-from" label="From" value={fromLocationId} onChange={setFromLocationId} locations={locations} />
        <LocationField id="xfer-to" label="To" value={toLocationId} onChange={setToLocationId} locations={locations} />
        <Field>
          <FieldLabel htmlFor="xfer-expected">Expected</FieldLabel>
          <Input
            id="xfer-expected"
            value={expectedQuantity}
            inputMode="numeric"
            onChange={(event) => setExpectedQuantity(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="xfer-actual">Confirmed</FieldLabel>
          <Input
            id="xfer-actual"
            value={actualQuantity}
            inputMode="numeric"
            onChange={(event) => setActualQuantity(event.target.value)}
          />
        </Field>
        <Button type="submit" disabled={!stockItemId || !fromLocationId || !toLocationId}>
          Confirm transfer
        </Button>
      </div>
    </form>
  );
}

function LocationField({
  id,
  label,
  value,
  onChange,
  locations,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  locations: LocationChoice[];
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <OptionSelect
        id={id}
        value={value}
        onValueChange={onChange}
        options={locations.map((location) => ({
          value: location.id,
          label: `${location.path} · ${location.name}`,
        }))}
      />
    </Field>
  );
}

function newKey() {
  return `web-xfer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
