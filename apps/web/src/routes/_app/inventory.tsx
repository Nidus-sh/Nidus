import { api } from "@itam/convex/api";
import { STOCK_MOVEMENT_TYPES, STOCK_MOVEMENT_LABELS, readConvexError, stockLabelPayload } from "@itam/shared";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { ArrowLeftRight, ChevronRight, PackagePlus, Trash2 } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AssetInvoices } from "~/components/asset-invoices";
import { DiscrepancyReview } from "~/components/discrepancy-review";
import { OfflineCountPanel } from "~/components/offline-count-panel";
import { OptionSelect } from "~/components/option-select";
import { FilterSelect, PageHeader, SearchInput, StatGrid, StatTile, formatWhen } from "~/components/page-kit";
import { PrintLabelButton } from "~/components/print-label";
import { ScanLabel } from "~/components/scan-label";
import { StockTransferForm } from "~/components/stock-transfer-form";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/ui/alert-dialog";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "~/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";

export const Route = createFileRoute("/_app/inventory")({
  /** `item` opens that stock item's side sheet, so search and links can point at one. */
  validateSearch: (search: Record<string, unknown>): { item?: string } =>
    typeof search.item === "string" && search.item ? { item: search.item } : {},
  component: InventoryPage,
});

/** At or below this many units (and above zero) an item shows as low. */
const LOW_STOCK_AT = 3;

type StockFilter = "all" | "low" | "out";
type StockRow = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  categoryName: string | null;
  onHand: number;
  locationCount: number;
};

function stockLevel(onHand: number) {
  if (onHand <= 0) return "out" as const;
  if (onHand <= LOW_STOCK_AT) return "low" as const;
  return "ok" as const;
}

function InventoryPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  const items = useQuery(api.stock.list, {});
  const locations = useQuery(api.locations.list, {});
  const openDiscrepancies = useQuery(api.discrepancies.list, { status: "open" });
  const canWrite = access?.permissions.includes("inventory.write") ?? false;
  const canWriteAssets = access?.permissions.includes("assets.write") ?? false;
  const canCount = canWrite || canWriteAssets;
  const [tab, setTab] = useState("stock");
  const [filter, setFilter] = useState<StockFilter>("all");
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const selected = search.item ?? null;
  const setSelected = (item: string | null) =>
    void navigate({ search: item ? { item } : {}, replace: true });
  const [creating, setCreating] = useState(false);
  const [transferring, setTransferring] = useState(false);

  const rows: StockRow[] = items?.items ?? [];
  const totals = useMemo(() => {
    let units = 0;
    let low = 0;
    let out = 0;
    for (const row of rows) {
      units += row.onHand;
      const level = stockLevel(row.onHand);
      if (level === "low") low += 1;
      if (level === "out") out += 1;
    }
    return { units, low, out };
  }, [rows]);
  const reviewCount = openDiscrepancies?.discrepancies.length ?? 0;

  function showFilter(next: StockFilter) {
    setFilter(next);
    setTab("stock");
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Inventory"
        description="Consumables and spares, counted by location."
        actions={
          canWrite ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={!items || !locations}
              onClick={() => setTransferring(true)}
            >
              <ArrowLeftRight />
              Transfer
            </Button>
            <Button type="button" onClick={() => setCreating(true)}>
              <PackagePlus />
              New item
            </Button>
          </div>
        ) : null
        }
      />

      <StatGrid>
        <StatTile label="Items" value={items ? rows.length : null} onClick={() => showFilter("all")} active={tab === "stock" && filter === "all"} />
        <StatTile label="Units on hand" value={items ? totals.units : null} />
        <StatTile
          label="Low stock"
          hint={`${LOW_STOCK_AT} or fewer`}
          value={items ? totals.low : null}
          tone={totals.low > 0 ? "warn" : undefined}
          onClick={() => showFilter("low")}
          active={tab === "stock" && filter === "low"}
        />
        <StatTile
          label="Out of stock"
          value={items ? totals.out : null}
          tone={totals.out > 0 ? "bad" : undefined}
          onClick={() => showFilter("out")}
          active={tab === "stock" && filter === "out"}
        />
      </StatGrid>

      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList className="w-full justify-start overflow-x-auto overflow-y-hidden [scrollbar-width:none] sm:w-auto">
          <TabsTrigger value="stock">Stock</TabsTrigger>
          <TabsTrigger value="review">
            Review
            {reviewCount > 0 ? (
              <Badge variant="secondary" className="ml-1 px-1.5 tabular-nums">
                {reviewCount}
              </Badge>
            ) : null}
          </TabsTrigger>
          {canCount ? <TabsTrigger value="counts">Counts</TabsTrigger> : null}
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>

        <TabsContent value="stock">
          <StockTable
            rows={rows}
            loading={items === undefined}
            capped={items?.capped ?? false}
            filter={filter}
            onFilterChange={setFilter}
            onOpen={setSelected}
          />
        </TabsContent>

        <TabsContent value="review">
          <DiscrepancyReview canAdjust={canWrite} canDismissStock={canWrite} canDismissOther={canCount} />
        </TabsContent>

        {canCount ? (
          <TabsContent value="counts" className="flex flex-col gap-4">
            <OfflineCountPanel />
            <CountSessions />
          </TabsContent>
        ) : null}

        <TabsContent value="activity">
          <ActivityTable />
        </TabsContent>
      </Tabs>

      <Sheet open={selected !== null} onOpenChange={(open) => (open ? null : setSelected(null))}>
        <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-xl">
          {selected ? (
            <StockDetail
              stockItemId={selected}
              canWrite={canWrite}
              locations={locations?.locations ?? []}
              onRemoved={() => setSelected(null)}
              onRestored={setSelected}
            />
          ) : null}
        </SheetContent>
      </Sheet>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New stock item</DialogTitle>
            <DialogDescription>Starts at zero. Record a receipt to add units.</DialogDescription>
          </DialogHeader>
          <CreateStockForm onCreated={() => setCreating(false)} />
        </DialogContent>
      </Dialog>

      <Dialog open={transferring} onOpenChange={setTransferring}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Transfer stock</DialogTitle>
            <DialogDescription>
              The confirmed quantity is what moves. A difference from the expected quantity goes to Review.
            </DialogDescription>
          </DialogHeader>
          {items && locations ? <StockTransferForm embedded items={items.items} locations={locations.locations} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}


function LevelBadge({ onHand }: { onHand: number }) {
  const level = stockLevel(onHand);
  if (level === "out") return <Badge variant="destructive">Out</Badge>;
  if (level === "low") {
    return (
      <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-400">
        Low
      </Badge>
    );
  }
  return null;
}

function StockTable({
  rows,
  loading,
  capped,
  filter,
  onFilterChange,
  onOpen,
}: {
  rows: StockRow[];
  loading: boolean;
  capped: boolean;
  filter: StockFilter;
  onFilterChange: (filter: StockFilter) => void;
  onOpen: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const categories = useMemo(
    () => [...new Set(rows.map((row) => row.categoryName).filter((name): name is string => Boolean(name)))].sort(),
    [rows],
  );
  const term = query.trim().toLowerCase();
  const visible = rows
    .filter((row) => (filter === "all" ? true : stockLevel(row.onHand) === filter))
    .filter((row) => (category === "all" ? true : row.categoryName === category))
    .filter((row) => !term || row.sku.toLowerCase().includes(term) || row.name.toLowerCase().includes(term))
    .sort((left, right) => left.sku.localeCompare(right.sku));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={query} onChange={setQuery} placeholder="Search SKU or name" label="Search stock" />
        <FilterSelect
          ariaLabel="Category"
          value={category}
          onValueChange={setCategory}
          options={[{ value: "all", label: "All categories" }, ...categories.map((name) => ({ value: name, label: name }))]}
        />
        <FilterSelect
          ariaLabel="Stock level"
          value={filter}
          onValueChange={(value) => onFilterChange(value as StockFilter)}
          options={[
            { value: "all", label: "Any level" },
            { value: "low", label: "Low stock" },
            { value: "out", label: "Out of stock" },
          ]}
        />
      </div>
      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>SKU</TableHead>
              <TableHead>Item</TableHead>
              <TableHead className="hidden md:table-cell">Category</TableHead>
              <TableHead className="hidden sm:table-cell text-right">Locations</TableHead>
              <TableHead className="text-right">On hand</TableHead>
              <TableHead className="w-8" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                  Loading stock…
                </TableCell>
              </TableRow>
            ) : visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                  {rows.length === 0 ? "No stock items yet." : "Nothing matches these filters."}
                </TableCell>
              </TableRow>
            ) : (
              visible.map((row) => (
                <TableRow
                  key={row.id}
                  className="cursor-pointer"
                  tabIndex={0}
                  onClick={() => onOpen(row.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onOpen(row.id);
                    }
                  }}
                >
                  <TableCell className="font-mono text-xs">{row.sku}</TableCell>
                  <TableCell className="max-w-[16rem] truncate font-medium">{row.name}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{row.categoryName ?? "—"}</TableCell>
                  <TableCell className="hidden text-right tabular-nums text-muted-foreground sm:table-cell">
                    {row.locationCount}
                  </TableCell>
                  <TableCell className="text-right">
                    <span className="inline-flex items-center justify-end gap-2">
                      <LevelBadge onHand={row.onHand} />
                      <span className="tabular-nums font-medium">{row.onHand}</span>
                      <span className="hidden w-10 text-left text-xs text-muted-foreground lg:inline">{row.unit}</span>
                    </span>
                  </TableCell>
                  <TableCell>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      {capped ? <p className="text-sm text-muted-foreground">Showing the first items. Search to narrow the list.</p> : null}
    </div>
  );
}

function StockDetail({
  stockItemId,
  canWrite,
  locations,
  onRemoved,
  onRestored,
}: {
  stockItemId: string;
  canWrite: boolean;
  locations: Array<{ id: string; name: string }>;
  onRemoved: () => void;
  onRestored: (stockItemId: string) => void;
}) {
  const detail = useQuery(api.stock.get, { stockItemId: stockItemId as never });
  if (detail === undefined) {
    return (
      <SheetHeader>
        <SheetTitle>Loading…</SheetTitle>
        <SheetDescription className="sr-only">Loading the stock item.</SheetDescription>
      </SheetHeader>
    );
  }
  const onHand = detail.balances.reduce((sum, row) => sum + row.quantity, 0);
  const balances = [...detail.balances].sort((left, right) => right.quantity - left.quantity);
  const movements = [...detail.movements].sort((left, right) => right.createdAt - left.createdAt);
  return (
    <>
      <SheetHeader className="border-b">
        <p className="font-mono text-xs text-muted-foreground">{detail.sku}</p>
        <SheetTitle className="text-lg">{detail.name}</SheetTitle>
        <SheetDescription>{detail.description ?? `Counted in ${detail.unit === "each" ? "units" : detail.unit}.`}</SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-6 p-4">
        <section className="flex flex-col gap-3">
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-semibold tabular-nums">{onHand}</span>
            <span className="text-sm text-muted-foreground">{detail.unit} on hand</span>
            <LevelBadge onHand={onHand} />
          </div>
          {balances.length === 0 ? (
            <p className="text-sm text-muted-foreground">Not stocked at any location yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border text-sm">
              {balances.map((row) => (
                <li key={row.locationId} className="flex items-center justify-between px-3 py-2">
                  <span>{row.locationName ?? "Unknown location"}</span>
                  <span className="tabular-nums font-medium">{row.quantity}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {canWrite ? (
          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-medium">Record a movement</h3>
            <MoveForm stockItemId={detail.id} locations={locations} />
          </section>
        ) : null}

        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-medium">History</h3>
          {movements.length === 0 ? (
            <p className="text-sm text-muted-foreground">No movements yet.</p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {movements.map((movement) => (
                <li key={movement.id} className="flex items-start justify-between gap-3 border-b pb-2 last:border-0">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {STOCK_MOVEMENT_LABELS[movement.movementType]}
                      <span className="font-normal text-muted-foreground">
                        {movementPlace(movement.fromLocationName, movement.toLocationName)}
                      </span>
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {[movement.reason, movement.actorName, formatWhen(movement.createdAt)].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <span className={`shrink-0 tabular-nums font-medium ${movement.quantity < 0 ? "text-muted-foreground" : ""}`}>
                    {signedQuantity(movement.movementType, movement.quantity)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <AssetInvoices stockItemId={detail.id} canWrite={canWrite} />

        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="sm" className="-ml-2">
              Label and QR code
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-3 pt-2">
            <ScanLabel title="Stock label" payload={stockLabelPayload(detail.sku)} />
            <div>
              <PrintLabelButton labels={[{ payload: stockLabelPayload(detail.sku), name: detail.name }]} />
            </div>
          </CollapsibleContent>
        </Collapsible>

        {canWrite ? (
          <RemoveStockItem
            stockItemId={detail.id}
            sku={detail.sku}
            name={detail.name}
            unit={detail.unit}
            onHand={onHand}
            locationCount={balances.filter((row) => row.quantity > 0).length}
            onRemoved={onRemoved}
            onRestored={onRestored}
          />
        ) : null}
      </div>
    </>
  );
}

/** The ledger stores issues and write-offs as negative; a transfer is the amount moved. */
function signedQuantity(type: (typeof STOCK_MOVEMENT_TYPES)[number], quantity: number) {
  if (type === "transfer") return String(quantity);
  if (quantity < 0) return `−${Math.abs(quantity)}`;
  return `+${quantity}`;
}

function RemoveStockItem({
  stockItemId,
  sku,
  name,
  unit,
  onHand,
  locationCount,
  onRemoved,
  onRestored,
}: {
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
  const [busy, setBusy] = useState(false);
  const units = `${onHand} ${unit === "each" ? (onHand === 1 ? "unit" : "units") : unit}`;

  function remove() {
    setBusy(true);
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
      .catch((error: unknown) => toast.error(readConvexError(error, "Could not remove the item.")))
      .finally(() => setBusy(false));
  }

  return (
    <section className="flex flex-col gap-2 border-t pt-4">
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button type="button" variant="outline" className="self-start text-destructive hover:text-destructive" disabled={busy}>
            <Trash2 />
            Remove item
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {onHand > 0
                ? `${units} at ${locationCount} ${locationCount === 1 ? "location" : "locations"} will be written off as an adjustment, then the item leaves the stock list.`
                : "The item leaves the stock list."}{" "}
              Its history, invoices, and audit trail are kept.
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
      <p className="text-xs text-muted-foreground">
        {onHand > 0 ? "Remaining units are written off first. " : ""}You can undo right after.
      </p>
    </section>
  );
}

function movementPlace(from: string | null, to: string | null) {
  if (from && to) return ` · ${from} → ${to}`;
  if (from) return ` · from ${from}`;
  if (to) return ` · to ${to}`;
  return "";
}


function CountSessions() {
  const sessions = useQuery(api.counts.list, {});
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-medium">Synced counts</h2>
        <p className="text-sm text-muted-foreground">Counts record variances. On-hand changes only when an adjustment is approved in Review.</p>
      </div>
      <div className="rounded-lg border p-4">
        {sessions === undefined ? (
          <p className="text-sm text-muted-foreground">Loading counts…</p>
        ) : sessions.sessions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No synced counts yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Session</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Counted by</TableHead>
                <TableHead className="text-right">When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sessions.sessions.map((session) => (
                <TableRow key={session.id}>
                  <TableCell className="font-mono text-xs">{session.clientSessionKey}</TableCell>
                  <TableCell className="capitalize">{session.status}</TableCell>
                  <TableCell>{session.startedByName}</TableCell>
                  <TableCell className="text-right text-muted-foreground">
                    {formatWhen(session.syncedAt ?? session.openedAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </section>
  );
}

function ActivityTable() {
  const activity = useQuery(api.operations.list, {});
  const rows: Array<{ id: string; kind: string; what: ReactNode; where: string; who: string; at: number }> = [];
  for (const row of activity?.stockTransfers ?? []) {
    rows.push({
      id: row.id,
      kind: "Stock transfer",
      what: <span><span className="font-mono text-xs">{row.sku}</span> × {row.quantity}</span>,
      where: `${row.fromPath ?? "—"} → ${row.toPath ?? "—"}`,
      who: row.actorName,
      at: row.createdAt,
    });
  }
  for (const row of activity?.assetTransfers ?? []) {
    rows.push({
      id: row.id,
      kind: "Asset move",
      what: (
        <span>
          <span className="font-mono text-xs">{row.assetTag}</span>
          {row.assigneeName ? <span className="text-muted-foreground"> · with {row.assigneeName}</span> : null}
        </span>
      ),
      where: `${row.fromPath ?? "—"} → ${row.toPath ?? "—"}`,
      who: row.actorName,
      at: row.createdAt,
    });
  }
  for (const row of activity?.adjustments ?? []) {
    rows.push({
      id: row.id,
      kind: "Adjustment",
      what: <span><span className="font-mono text-xs">{row.sku}</span> × {row.quantity}</span>,
      where: "—",
      who: row.actorName,
      at: row.createdAt,
    });
  }
  rows.sort((left, right) => right.at - left.at);
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Type</TableHead>
            <TableHead>What</TableHead>
            <TableHead className="hidden md:table-cell">Where</TableHead>
            <TableHead className="hidden sm:table-cell">By</TableHead>
            <TableHead className="text-right">When</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {activity === undefined ? (
            <TableRow>
              <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                Loading activity…
              </TableCell>
            </TableRow>
          ) : rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                No transfers or adjustments yet.
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => (
              <TableRow key={`${row.kind}-${row.id}`}>
                <TableCell>
                  <Badge variant="outline">{row.kind}</Badge>
                </TableCell>
                <TableCell>{row.what}</TableCell>
                <TableCell className="hidden text-muted-foreground md:table-cell">{row.where}</TableCell>
                <TableCell className="hidden sm:table-cell">{row.who}</TableCell>
                <TableCell className="text-right text-muted-foreground">{formatWhen(row.at)}</TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}

function CreateStockForm({ onCreated }: { onCreated: () => void }) {
  const create = useMutation(api.stock.create);
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("each");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void create({ sku, name, ...(unit.trim() ? { unit: unit.trim() } : {}) })
          .then(() => {
            toast.success("Stock item created");
            onCreated();
          })
          .catch((error: unknown) => toast.error(readConvexError(error, "Could not create the item.")))
          .finally(() => setBusy(false));
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <Field>
          <FieldLabel htmlFor="sku">SKU</FieldLabel>
          <Input id="sku" value={sku} onChange={(event) => setSku(event.target.value)} placeholder="CBL-USBC-1M" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="stock-name">Name</FieldLabel>
          <Input id="stock-name" value={name} onChange={(event) => setName(event.target.value)} required />
        </Field>
      </div>
      <Field className="max-w-40">
        <FieldLabel htmlFor="stock-unit">Unit</FieldLabel>
        <Input id="stock-unit" value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="each" />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>
          Create item
        </Button>
      </div>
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
  const locationOptions = locations.map((location) => ({ value: location.id, label: location.name }));
  return (
    <form
      className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2"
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
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit">Record movement</Button>
      </div>
    </form>
  );
}
