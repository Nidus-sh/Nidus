import { api } from "@itam/convex/api";
import { STOCK_MOVEMENT_TYPES, STOCK_MOVEMENT_LABELS, readConvexError, stockLabelPayload } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { AssetInvoices } from "~/components/asset-invoices";
import { DiscrepancyReview } from "~/components/discrepancy-review";
import { OfflineCountPanel } from "~/components/offline-count-panel";
import { PrintLabelButton } from "~/components/print-label";
import { ScanLabel } from "~/components/scan-label";
import { StockTransferForm } from "~/components/stock-transfer-form";
import { OptionSelect } from "~/components/option-select";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";

export const Route = createFileRoute("/_app/inventory")({
  component: InventoryPage,
});

function InventoryPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  const items = useQuery(api.stock.list, {});
  const locations = useQuery(api.locations.list, {});
  const sessions = useQuery(api.counts.list, {});
  const canWrite = access?.permissions.includes("inventory.write") ?? false;
  const canCount = canWrite || (access?.permissions.includes("assets.write") ?? false);
  const activity = useQuery(api.operations.list, {});
  const [selected, setSelected] = useState("");
  const detail = useQuery(api.stock.get, selected ? { stockItemId: selected as never } : "skip");

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Inventory</h1>
        <p className="text-sm text-muted-foreground">
          Each movement writes the ledger row, the current balance, and an audit event together. A count
          does not change on-hand until someone approves an adjustment.
        </p>
      </div>
      {canWrite ? <CreateStockForm /> : null}
      {canWrite && items && locations ? (
        <StockTransferForm items={items.items} locations={locations.locations} />
      ) : null}
      {canCount ? <OfflineCountPanel /> : null}
      <DiscrepancyReview
        canAdjust={canWrite}
        canDismissStock={canWrite}
        canDismissOther={canWrite || (access?.permissions.includes("assets.write") ?? false)}
      />
      {items === undefined ? (
        <p className="text-sm text-muted-foreground">Loading stock…</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>SKU</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Unit</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.items.map((item) => (
              <TableRow key={item.id}>
                <TableCell className="font-mono text-xs">{item.sku}</TableCell>
                <TableCell>{item.name}</TableCell>
                <TableCell>{item.unit}</TableCell>
                <TableCell>
                  <Button type="button" size="sm" variant="outline" onClick={() => setSelected(item.id)}>
                    Movements
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {selected && detail ? (
        <div className="flex flex-col gap-3">
          <h2 className="font-medium">{detail.sku}</h2>
          <ScanLabel title="Stock label" payload={stockLabelPayload(detail.sku)} />
          <div>
            <PrintLabelButton labels={[{ payload: stockLabelPayload(detail.sku), name: detail.name }]} />
          </div>
          <p className="text-sm">
            On hand:{" "}
            {detail.balances.length === 0
              ? "0"
              : detail.balances.map((row) => row.quantity).reduce((sum, qty) => sum + qty, 0)}
          </p>
          {canWrite && locations ? (
            <MoveForm stockItemId={detail.id} locations={locations.locations} />
          ) : null}
          <AssetInvoices stockItemId={detail.id} canWrite={canWrite} />
          <ul className="text-sm text-muted-foreground">
            {detail.movements.map((movement) => (
              <li key={movement.id}>
                {STOCK_MOVEMENT_LABELS[movement.movementType]} {movement.quantity}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div>
        <h2 className="font-medium">Recent transfers and adjustments</h2>
        <ul className="mt-2 text-sm text-muted-foreground">
          {(activity?.stockTransfers ?? []).map((row) => (
            <li key={row.id}>
              Transfer {row.sku} · {row.quantity} · {row.fromPath ?? "—"} → {row.toPath ?? "—"} · {row.actorName} ·{" "}
              {new Date(row.createdAt).toLocaleString()}
            </li>
          ))}
          {(activity?.assetTransfers ?? []).map((row) => (
            <li key={row.id}>
              Asset {row.assetTag} · {row.fromPath ?? "—"} → {row.toPath ?? "—"}
              {row.assigneeName ? ` · still with ${row.assigneeName}` : ""} · {row.actorName} ·{" "}
              {new Date(row.createdAt).toLocaleString()}
            </li>
          ))}
          {(activity?.adjustments ?? []).map((row) => (
            <li key={row.id}>
              Adjustment {row.sku} · {row.quantity} · {row.actorName} · {new Date(row.createdAt).toLocaleString()}
            </li>
          ))}
          {activity &&
          activity.stockTransfers.length === 0 &&
          activity.assetTransfers.length === 0 &&
          activity.adjustments.length === 0 ? (
            <li>No transfers or adjustments yet.</li>
          ) : null}
        </ul>
      </div>
      <div>
        <h2 className="font-medium">Count sessions</h2>
        <ul className="mt-2 text-sm text-muted-foreground">
          {(sessions?.sessions ?? []).map((session) => (
            <li key={session.id}>
              {session.clientSessionKey} · {session.status} · {session.startedByName} ·{" "}
              {new Date(session.syncedAt ?? session.openedAt).toLocaleString()}
            </li>
          ))}
          {sessions && sessions.sessions.length === 0 ? <li>No synced counts yet.</li> : null}
        </ul>
      </div>
    </div>
  );
}

function CreateStockForm() {
  const create = useMutation(api.stock.create);
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void create({ sku, name })
          .then(() => {
            setSku("");
            setName("");
            toast.success("Stock item created");
          })
          .catch((error: unknown) => toast.error(readConvexError(error, "Could not create the item.")));
      }}
    >
      <Field>
        <FieldLabel htmlFor="sku">SKU</FieldLabel>
        <Input id="sku" value={sku} onChange={(event) => setSku(event.target.value)} required />
      </Field>
      <Field>
        <FieldLabel htmlFor="stock-name">Name</FieldLabel>
        <Input id="stock-name" value={name} onChange={(event) => setName(event.target.value)} required />
      </Field>
      <Button type="submit">Add stock item</Button>
    </form>
  );
}

function MoveForm({
  stockItemId,
  locations,
}: {
  stockItemId: string;
  locations: Array<{ id: string; name: string }>;
}) {
  const move = useMutation(api.stock.move);
  const [movementType, setMovementType] = useState<(typeof STOCK_MOVEMENT_TYPES)[number]>("receipt");
  const [quantity, setQuantity] = useState("1");
  const [fromLocationId, setFromLocationId] = useState("");
  const [toLocationId, setToLocationId] = useState("");
  const needsFrom = movementType === "issue" || movementType === "transfer";
  const needsTo = movementType !== "issue";
  const ledgerTypes = STOCK_MOVEMENT_TYPES.filter((value) => value !== "transfer" && value !== "count");
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void move({
          stockItemId: stockItemId as never,
          movementType,
          quantity: Number(quantity),
          ...(needsFrom && fromLocationId ? { fromLocationId: fromLocationId as never } : {}),
          ...(needsTo && toLocationId ? { toLocationId: toLocationId as never } : {}),
        })
          .then(() => toast.success("Movement recorded"))
          .catch((error: unknown) => toast.error(readConvexError(error, "Movement failed.")));
      }}
    >
      <Field>
        <FieldLabel htmlFor="move-type">Type</FieldLabel>
        <OptionSelect
          id="move-type"
          value={movementType}
          onValueChange={(value) => setMovementType(value as typeof movementType)}
          options={ledgerTypes.map((value) => ({ value, label: STOCK_MOVEMENT_LABELS[value] }))}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="qty">Quantity</FieldLabel>
        <Input id="qty" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
      </Field>
      {needsFrom ? (
        <LocationSelect label="From" value={fromLocationId} onChange={setFromLocationId} locations={locations} />
      ) : null}
      {needsTo ? (
        <LocationSelect label="To" value={toLocationId} onChange={setToLocationId} locations={locations} />
      ) : null}
      <Button type="submit">Record movement</Button>
    </form>
  );
}

function LocationSelect({
  label,
  value,
  onChange,
  locations,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  locations: Array<{ id: string; name: string }>;
}) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <OptionSelect
        value={value}
        onValueChange={onChange}
        options={locations.map((location) => ({ value: location.id, label: location.name }))}
      />
    </Field>
  );
}
