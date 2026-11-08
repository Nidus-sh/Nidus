import { api } from "@itam/convex/api";
import { STOCK_MOVEMENT_LABELS, STOCK_MOVEMENT_TYPES, readConvexError, stockLabelPayload } from "@itam/shared";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { ChevronRight, MoreHorizontal, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AssetInvoices } from "~/components/asset-invoices";
import { OptionSelect } from "~/components/option-select";
import {
  DetailList,
  Page,
  PageHeader,
  Section,
  StatGrid,
  StatTile,
  TableFrame,
  TableMessage,
  formatWhen,
} from "~/components/page-kit";
import { PrintLabelButton } from "~/components/print-label";
import { ScanLabel } from "~/components/scan-label";
import { LevelBadge, LOW_STOCK_AT, stockLevel } from "~/components/stock-level";
import { ToneBadge } from "~/components/status-badges";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "~/components/ui/dropdown-menu";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";

export const Route = createFileRoute("/_app/inventory/$itemId")({
  component: StockItemPage,
});

function StockItemPage() {
  const { itemId } = Route.useParams();
  const navigate = useNavigate();
  const access = useQuery(api.authz.getMyAccess, {});
  const detail = useQuery(api.stock.get, { stockItemId: itemId as never });
  const locations = useQuery(api.locations.list, {});
  const categories = useQuery(api.categories.list, {});
  const canWrite = access?.permissions.includes("inventory.write") ?? false;
  const [confirmRemove, setConfirmRemove] = useState(false);

  if (detail === undefined) {
    return <p className="text-sm text-muted-foreground">Loading stock item…</p>;
  }
  if (detail === null) {
    return <p className="text-sm text-muted-foreground">This stock item was not found in your company.</p>;
  }

  const onHand = detail.balances.reduce((sum, row) => sum + row.quantity, 0);
  const balances = [...detail.balances].sort((left, right) => right.quantity - left.quantity);
  const stockedAt = balances.filter((row) => row.quantity > 0).length;
  const movements = [...detail.movements].sort((left, right) => right.createdAt - left.createdAt);
  const level = stockLevel(onHand);
  const unitLabel = detail.unit === "each" ? "units" : detail.unit;
  const categoryName =
    categories?.categories.find((category: { id: string; name: string }) => category.id === detail.categoryId)?.name ?? null;

  return (
    <Page>
      <PageHeader
        eyebrow={
          <span className="flex items-center gap-1">
            <Link to="/inventory" className="hover:text-foreground hover:underline">
              Inventory
            </Link>
            <ChevronRight className="size-3" />
            <span className="font-mono">{detail.sku}</span>
          </span>
        }
        title={detail.name}
        description={
          <span className="mt-1 flex flex-wrap items-center gap-2">
            {detail.isArchived ? <ToneBadge tone="neutral">Removed</ToneBadge> : null}
            <LevelBadge onHand={onHand} />
            <span className="text-muted-foreground">{detail.description ?? `Counted in ${unitLabel}.`}</span>
          </span>
        }
        actions={
          <>
            <PrintLabelButton labels={[{ payload: stockLabelPayload(detail.sku), name: detail.name }]} />
            {canWrite && !detail.isArchived ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline" size="icon" aria-label="More actions">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem variant="destructive" onSelect={() => setConfirmRemove(true)}>
                    <Trash2 />
                    Remove item
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </>
        }
      />

      <StatGrid>
        <StatTile
          label="On hand"
          value={onHand}
          hint={unitLabel}
          tone={level === "out" ? "bad" : level === "low" ? "warn" : undefined}
        />
        <StatTile label="Locations" value={stockedAt} hint={stockedAt === 1 ? "has stock" : "have stock"} />
        <StatTile label="Low at" value={<span className="text-lg">{LOW_STOCK_AT} or fewer</span>} />
        <StatTile
          label="Last movement"
          value={<span className="truncate text-lg">{movements[0] ? formatWhen(movements[0].createdAt) : "—"}</span>}
          hint={movements[0] ? STOCK_MOVEMENT_LABELS[movements[0].movementType] : undefined}
        />
      </StatGrid>

      <Tabs defaultValue="overview" className="gap-4">
        <TabsList className="w-full justify-start overflow-x-auto overflow-y-hidden [scrollbar-width:none] sm:w-auto">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
          <TabsTrigger value="invoices">Invoices</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="flex min-w-0 flex-col gap-6">
              <Section title="Details">
                <div className="rounded-lg border p-4">
                  <DetailList
                    items={[
                      ["SKU", <span className="font-mono">{detail.sku}</span>],
                      ["Category", categoryName],
                      ["Unit", detail.unit],
                      ["Description", detail.description],
                    ]}
                  />
                </div>
              </Section>
              <Section title="Stock by location">
                <TableFrame>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Location</TableHead>
                        <TableHead className="text-right">On hand</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {balances.length === 0 ? (
                        <TableMessage colSpan={2}>Not stocked at any location yet.</TableMessage>
                      ) : (
                        balances.map((row) => (
                          <TableRow key={row.locationId}>
                            <TableCell>{row.locationName ?? "Unknown location"}</TableCell>
                            <TableCell className="text-right tabular-nums font-medium">{row.quantity}</TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </TableFrame>
              </Section>
            </div>
            <div className="flex min-w-0 flex-col gap-6">
              {canWrite && !detail.isArchived ? (
                <Section title="Record a movement">
                  <MoveForm stockItemId={detail.id} locations={locations?.locations ?? []} />
                </Section>
              ) : null}
              <Section title="Label">
                <ScanLabel title="Stock label" payload={stockLabelPayload(detail.sku)} />
              </Section>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="history">
          <TableFrame>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Movement</TableHead>
                  <TableHead className="hidden md:table-cell">Reason</TableHead>
                  <TableHead className="hidden sm:table-cell">By</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  <TableHead className="text-right">When</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {movements.length === 0 ? (
                  <TableMessage colSpan={5}>No movements yet.</TableMessage>
                ) : (
                  movements.map((movement) => (
                    <TableRow key={movement.id}>
                      <TableCell>
                        <span className="font-medium">{STOCK_MOVEMENT_LABELS[movement.movementType]}</span>
                        <span className="text-muted-foreground">
                          {movementPlace(movement.fromLocationName, movement.toLocationName)}
                        </span>
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground md:table-cell">{movement.reason ?? "—"}</TableCell>
                      <TableCell className="hidden sm:table-cell">{movement.actorName ?? "—"}</TableCell>
                      <TableCell
                        className={`text-right tabular-nums font-medium ${movement.quantity < 0 ? "text-muted-foreground" : ""}`}
                      >
                        {signedQuantity(movement.movementType, movement.quantity)}
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">{formatWhen(movement.createdAt)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableFrame>
          {movements.length >= 20 ? (
            <p className="mt-2 text-sm text-muted-foreground">Showing the 20 most recent movements.</p>
          ) : null}
        </TabsContent>

        <TabsContent value="invoices">
          <AssetInvoices stockItemId={detail.id} canWrite={canWrite} />
        </TabsContent>
      </Tabs>

      <RemoveStockItemDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        stockItemId={detail.id}
        sku={detail.sku}
        name={detail.name}
        unit={detail.unit}
        onHand={onHand}
        locationCount={stockedAt}
        onRemoved={() => void navigate({ to: "/inventory" })}
        onRestored={(id) => void navigate({ to: "/inventory/$itemId", params: { itemId: id } })}
      />
    </Page>
  );
}

/** The ledger stores issues and write-offs as negative; a transfer is the amount moved. */
function signedQuantity(type: (typeof STOCK_MOVEMENT_TYPES)[number], quantity: number) {
  if (type === "transfer") return String(quantity);
  if (quantity < 0) return `−${Math.abs(quantity)}`;
  return `+${quantity}`;
}

function movementPlace(from: string | null, to: string | null) {
  if (from && to) return ` · ${from} → ${to}`;
  if (from) return ` · from ${from}`;
  if (to) return ` · to ${to}`;
  return "";
}

function RemoveStockItemDialog({
  open,
  onOpenChange,
  stockItemId,
  sku,
  name,
  unit,
  onHand,
  locationCount,
  onRemoved,
  onRestored,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stockItemId: string;
  sku: string;
  name: string;
  unit: string;
  onHand: number;
  locationCount: number;
  onRemoved: () => void;
  onRestored: (stockItemId: string) => void;
}) {
  const archive = useMutation(api.stock.archive);
  const restore = useMutation(api.stock.restore);
  const units = `${onHand} ${unit === "each" ? (onHand === 1 ? "unit" : "units") : unit}`;

  function remove() {
    void archive({ stockItemId: stockItemId as never, ...(onHand > 0 ? { writeOffRemaining: true } : {}) })
      .then((result) => {
        onRemoved();
        toast.success(result.writtenOff > 0 ? `${sku} removed. ${result.writtenOff} written off.` : `${sku} removed.`, {
          action: {
            label: "Undo",
            onClick: () => {
              void restore({ stockItemId: stockItemId as never })
                .then(() => {
                  toast.success(
                    result.writtenOff > 0 ? `${sku} is back. Record a receipt to put the units back.` : `${sku} is back.`,
                  );
                  onRestored(stockItemId);
                })
                .catch((error: unknown) => toast.error(readConvexError(error, "Could not restore the item.")));
            },
          },
        });
      })
      .catch((error: unknown) => toast.error(readConvexError(error, "Could not remove the item.")));
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {onHand > 0
              ? `${units} at ${locationCount} ${locationCount === 1 ? "location" : "locations"} will be written off as an adjustment, then the item leaves the stock list.`
              : "The item leaves the stock list."}{" "}
            Its history, invoices, and audit trail are kept. You can undo right after.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={remove}>
            {onHand > 0 ? `Write off ${onHand} and remove` : "Remove item"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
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
  const locationOptions = locations.map((location) => ({ value: location.id, label: location.name }));
  return (
    <form
      className="grid gap-3 rounded-lg border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        void move({
          stockItemId: stockItemId as never,
          movementType,
          quantity: Number(quantity),
          ...(needsFrom && fromLocationId ? { fromLocationId: fromLocationId as never } : {}),
          ...(needsTo && toLocationId ? { toLocationId: toLocationId as never } : {}),
        })
          .then(() => {
            setQuantity("1");
            toast.success("Movement recorded");
          })
          .catch((error: unknown) => toast.error(readConvexError(error, "Movement failed.")));
      }}
    >
      <div className="grid grid-cols-2 gap-3">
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
          <Input id="qty" inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
        </Field>
      </div>
      {needsFrom ? (
        <Field>
          <FieldLabel htmlFor="move-from">From</FieldLabel>
          <OptionSelect id="move-from" value={fromLocationId} onValueChange={setFromLocationId} options={locationOptions} />
        </Field>
      ) : null}
      {needsTo ? (
        <Field>
          <FieldLabel htmlFor="move-to">To</FieldLabel>
          <OptionSelect id="move-to" value={toLocationId} onValueChange={setToLocationId} options={locationOptions} />
        </Field>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit">Record movement</Button>
      </div>
    </form>
  );
}
