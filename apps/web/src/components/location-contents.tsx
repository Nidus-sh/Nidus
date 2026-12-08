import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { ItemSearchPicker, type ItemHit } from "~/components/item-search-picker";
import { LocationCombobox } from "~/components/location-picker";
import { Section, TableFrame, TableMessage, clickableRow } from "~/components/page-kit";
import { AssetStatusBadge } from "~/components/status-badges";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";

/** Most assets added in one go; matches `MOVE_TO_LOCATION_MAX` on the server. */
const ADD_ASSETS_MAX = 100;

/**
 * The assets and stock at a location and everything under it (#118), with
 * ways to put more there: move assets in, receive stock, or transfer stock
 * in from another location.
 */
export function LocationContents({
  locationId,
  locationName,
  canWriteAssets,
  canWriteStock,
}: {
  locationId: string;
  locationName: string;
  canWriteAssets: boolean;
  canWriteStock: boolean;
}) {
  const navigate = useNavigate();
  const contents = useQuery(api.locations.contents, { locationId: locationId as never });
  const [addingAssets, setAddingAssets] = useState(false);
  const [addingStock, setAddingStock] = useState(false);
  if (contents === undefined) {
    return <p className="text-sm text-muted-foreground">Loading what is here…</p>;
  }
  const nestedAssets = contents.assets.some((row) => row.locationId !== locationId);
  const nestedStock = contents.stock.some((row) => row.locationId !== locationId);

  return (
    <>
      {contents.canAssets ? (
        <Section
          title={`Assets (${contents.assets.length})`}
          description={nestedAssets ? "Here and in the locations under it." : undefined}
          actions={
            canWriteAssets ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setAddingAssets(true)}>
                <Plus />
                Add assets
              </Button>
            ) : null
          }
        >
          <TableFrame>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tag</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead className="hidden sm:table-cell">Status</TableHead>
                  {nestedAssets ? <TableHead className="hidden md:table-cell">Where</TableHead> : null}
                  <TableHead className="hidden md:table-cell">Holder</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {contents.assets.length === 0 ? (
                  <TableMessage colSpan={nestedAssets ? 5 : 4}>No assets are at this location.</TableMessage>
                ) : (
                  contents.assets.map((row) => (
                    <TableRow
                      key={row.id}
                      {...clickableRow(() => void navigate({ to: "/assets/$assetId", params: { assetId: row.id } }))}
                    >
                      <TableCell className="font-mono text-xs">{row.assetTag}</TableCell>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      <TableCell className="hidden sm:table-cell">
                        <AssetStatusBadge status={row.status} />
                      </TableCell>
                      {nestedAssets ? (
                        <TableCell className="hidden md:table-cell">{row.locationName ?? "—"}</TableCell>
                      ) : null}
                      <TableCell className="hidden md:table-cell">
                        {row.assigneeName ?? <span className="text-muted-foreground">—</span>}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableFrame>
        </Section>
      ) : null}

      {contents.canStock ? (
        <Section
          title={`Stock (${contents.stock.length})`}
          description={nestedStock ? "On hand here and in the locations under it." : undefined}
          actions={
            canWriteStock ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setAddingStock(true)}>
                <Plus />
                Add stock
              </Button>
            ) : null
          }
        >
          <TableFrame>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>SKU</TableHead>
                  <TableHead>Name</TableHead>
                  {nestedStock ? <TableHead className="hidden md:table-cell">Where</TableHead> : null}
                  <TableHead className="text-right">On hand</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {contents.stock.length === 0 ? (
                  <TableMessage colSpan={nestedStock ? 4 : 3}>No stock is on hand at this location.</TableMessage>
                ) : (
                  contents.stock.map((row) => (
                    <TableRow
                      key={`${row.stockItemId}-${row.locationId}`}
                      {...clickableRow(() => void navigate({ to: "/inventory/$itemId", params: { itemId: row.stockItemId } }))}
                    >
                      <TableCell className="font-mono text-xs">{row.sku}</TableCell>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      {nestedStock ? <TableCell className="hidden md:table-cell">{row.locationName}</TableCell> : null}
                      <TableCell className="text-right tabular-nums">
                        {row.quantity} {row.unit}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableFrame>
        </Section>
      ) : null}

      {contents.capped ? (
        <p className="text-xs text-muted-foreground">This location holds more than this page lists. Search Assets or Inventory for the rest.</p>
      ) : null}

      {canWriteAssets ? (
        <AddAssetsDialog
          open={addingAssets}
          onOpenChange={setAddingAssets}
          locationId={locationId}
          locationName={locationName}
          hereIds={contents.assets.filter((row) => row.locationId === locationId).map((row) => row.id)}
        />
      ) : null}
      {canWriteStock ? (
        <AddStockDialog open={addingStock} onOpenChange={setAddingStock} locationId={locationId} locationName={locationName} />
      ) : null}
    </>
  );
}

function AddAssetsDialog({
  open,
  onOpenChange,
  locationId,
  locationName,
  hereIds,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locationId: string;
  locationName: string;
  /** Assets already at exactly this location, left out of the picker. */
  hereIds: string[];
}) {
  const moveToLocation = useMutation(api.assets.moveToLocation);
  const [picked, setPicked] = useState<ItemHit[]>([]);
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const close = (next: boolean) => {
    if (!next) {
      setPicked([]);
      setNote("");
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add assets to {locationName}</DialogTitle>
          <DialogDescription>
            Each asset is transferred here and keeps its holder. Its history shows where it came from.
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="add-asset-search">Asset</FieldLabel>
          <ItemSearchPicker
            id="add-asset-search"
            kind="asset"
            selected={null}
            placeholder="Search by tag, serial, or name"
            excludeIds={[...hereIds, ...picked.map((hit) => hit.id)]}
            onPick={(hit) => setPicked((current) => (current.length >= ADD_ASSETS_MAX ? current : [...current, hit]))}
          />
        </Field>
        {picked.length > 0 ? (
          <ul className="flex max-h-60 flex-col divide-y overflow-y-auto rounded-md border text-sm">
            {picked.map((hit) => (
              <li key={hit.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                <span className="min-w-0 truncate">
                  <span className="font-mono text-xs">{hit.code}</span> · {hit.name}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${hit.code}`}
                  onClick={() => setPicked((current) => current.filter((row) => row.id !== hit.id))}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Pick one or more assets. You can add up to {ADD_ASSETS_MAX} at a time.</p>
        )}
        <Field>
          <FieldLabel htmlFor="add-asset-note">Note (optional)</FieldLabel>
          <Input id="add-asset-note" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} />
        </Field>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={picked.length === 0 || pending}
            onClick={() => {
              setPending(true);
              void moveToLocation({
                assetIds: picked.map((hit) => hit.id) as never,
                toLocationId: locationId as never,
                ...(note.trim() ? { note: note.trim() } : {}),
              })
                .then((result) => {
                  toast.success(
                    result.moved === 1 ? `Moved 1 asset to ${locationName}.` : `Moved ${result.moved} assets to ${locationName}.`,
                  );
                  close(false);
                })
                .catch((error: unknown) => toast.error(readConvexError(error, "The assets were not moved.")))
                .finally(() => setPending(false));
            }}
          >
            {picked.length > 1 ? `Move ${picked.length} assets here` : "Move here"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const RECEIVE = "receive";

function AddStockDialog({
  open,
  onOpenChange,
  locationId,
  locationName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locationId: string;
  locationName: string;
}) {
  const move = useMutation(api.stock.move);
  const [item, setItem] = useState<ItemHit | null>(null);
  const [source, setSource] = useState(RECEIVE);
  const [quantity, setQuantity] = useState("1");
  const [pending, setPending] = useState(false);
  const idempotencyKey = useRef(newKey());
  const detail = useQuery(api.stock.get, item ? { stockItemId: item.id as never } : "skip");
  const sources = (detail?.balances ?? []).filter((row) => row.locationId !== locationId && row.quantity > 0);
  const amount = Number(quantity);
  const valid = Number.isInteger(amount) && amount > 0;
  const close = (next: boolean) => {
    if (!next) {
      setItem(null);
      setSource(RECEIVE);
      setQuantity("1");
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add stock to {locationName}</DialogTitle>
          <DialogDescription>Receive new stock here, or move it in from another location.</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="add-stock-item">Stock item</FieldLabel>
          <ItemSearchPicker
            id="add-stock-item"
            kind="stock"
            selected={item}
            placeholder="Search by SKU or name"
            onPick={(hit) => {
              setItem(hit);
              setSource(RECEIVE);
            }}
          />
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
          <Field>
            <FieldLabel htmlFor="add-stock-source">From</FieldLabel>
            <LocationCombobox
              id="add-stock-source"
              value={source === RECEIVE ? "" : source}
              onValueChange={(next) => setSource(next || RECEIVE)}
              noneLabel="New stock (receipt)"
              placeholder="New stock (receipt)"
              locations={sources.map((row) => ({
                id: row.locationId,
                name: row.locationName ?? "Another location",
                detail: `${row.quantity} on hand`,
              }))}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="add-stock-qty">Quantity</FieldLabel>
            <Input id="add-stock-qty" inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
          </Field>
        </div>
        {item && detail && sources.length === 0 ? (
          <FieldDescription>None of this item is on hand anywhere else, so it can only be received.</FieldDescription>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!item || !valid || pending}
            onClick={() => {
              if (!item) return;
              setPending(true);
              void move({
                stockItemId: item.id as never,
                quantity: amount,
                toLocationId: locationId as never,
                idempotencyKey: idempotencyKey.current,
                ...(source === RECEIVE
                  ? { movementType: "receipt" as const }
                  : { movementType: "transfer" as const, fromLocationId: source as never }),
              })
                .then(() => {
                  idempotencyKey.current = newKey();
                  toast.success(`Added ${amount} ${item.code} to ${locationName}.`);
                  close(false);
                })
                .catch((error: unknown) => toast.error(readConvexError(error, "The stock was not added.")))
                .finally(() => setPending(false));
            }}
          >
            {source === RECEIVE ? "Receive here" : "Move here"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function newKey() {
  return `web-location-stock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
