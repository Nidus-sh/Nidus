import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { formatMinor, readConvexError } from "@itam/shared";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { ChevronRight, ExternalLink, Link2, Pencil, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  Page,
  PageHeader,
  SearchInput,
  Section,
  StatGrid,
  StatTile,
  TableFrame,
  TableMessage,
  formatDate,
} from "~/components/page-kit";
import { PageSkeleton } from "~/components/loading";
import { InvoiceReview } from "~/components/invoice-review";
import { isoDate, utcDateMs } from "~/components/category-fields";
import { MoneyFields, moneyDraft, readMoney } from "~/components/money-fields";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { ToneBadge } from "~/components/status-badges";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";

export const Route = createFileRoute("/_app/invoices/$invoiceId")({
  head: () => ({ meta: [{ title: "Invoice · Nidus" }] }),
  component: InvoicePage,
});

function InvoicePage() {
  const { invoiceId } = Route.useParams();
  const navigate = useNavigate();
  const access = useQuery(api.authz.getMyAccess, {});
  const invoice = useQuery(api.invoices.get, access ? { invoiceId: invoiceId as Id<"invoices"> } : "skip");
  const unlink = useMutation(api.invoices.unlink);
  const [busy, setBusy] = useState(false);
  const [linking, setLinking] = useState(false);
  const [editing, setEditing] = useState(false);
  const canReadAssets = access?.permissions.includes("assets.read") ?? false;
  const canReadStock = access?.permissions.includes("inventory.read") ?? false;
  const canWriteAssets = access?.permissions.includes("assets.write") ?? false;
  const canWriteStock = access?.permissions.includes("inventory.write") ?? false;
  const canLink = (canReadAssets && canWriteAssets) || (canReadStock && canWriteStock);
  const canEdit = canWriteAssets || canWriteStock;

  async function remove(target: { assetId: Id<"assets"> } | { stockItemId: Id<"stockItems"> }) {
    setBusy(true);
    try {
      await unlink({ invoiceId: invoiceId as Id<"invoices">, ...target });
      toast.success("Unlinked. The invoice stays in the library.");
    } catch (error) {
      toast.error(readConvexError(error, "Could not unlink the invoice."));
    } finally {
      setBusy(false);
    }
  }

  if (invoice === undefined) {
    return <PageSkeleton variant="detail" label="Loading invoice…" />;
  }
  if (invoice === null) {
    return (
      <Page>
        <PageHeader
          eyebrow={
            <Link to="/invoices" className="hover:text-foreground hover:underline">
              Invoices
            </Link>
          }
          title="Invoice not found"
          description="This invoice was not found in your company."
        />
      </Page>
    );
  }

  const isPdf = invoice.contentType === "application/pdf";
  const isImage = invoice.contentType.startsWith("image/");
  const nothingLinked = invoice.assets.length === 0 && invoice.stock.length === 0;

  return (
    <Page>
      <PageHeader
        eyebrow={
          <span className="flex items-center gap-1">
            <Link to="/invoices" className="hover:text-foreground hover:underline">
              Invoices
            </Link>
            <ChevronRight className="size-3" />
          </span>
        }
        title={invoice.invoiceNumber ?? "No number"}
        description={[
          invoice.vendor,
          invoice.invoiceDate !== null ? `dated ${formatDate(invoice.invoiceDate)}` : null,
          invoice.fileName,
          `added ${formatDate(invoice.createdAt)}`,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            {invoice.url ? (
              <Button asChild variant="outline">
                <a href={invoice.url} target="_blank" rel="noreferrer">
                  <ExternalLink />
                  Open file
                </a>
              </Button>
            ) : null}
            {canEdit ? (
              <Button type="button" variant="outline" onClick={() => setEditing(true)}>
                <Pencil />
                Edit details
              </Button>
            ) : null}
            {canLink ? (
              <Button type="button" onClick={() => setLinking(true)}>
                <Link2 />
                Link items
              </Button>
            ) : null}
          </>
        }
      />

      <StatGrid>
        <StatTile
          label="Amount"
          value={
            invoice.amountMinor !== null && invoice.currency ? (
              <span className="tabular-nums">{formatMinor(invoice.amountMinor, invoice.currency)}</span>
            ) : (
              <span className="text-lg">Not recorded</span>
            )
          }
          hint={invoice.amountMinor === null && canEdit ? "Add it from Edit details" : undefined}
          {...(canEdit ? { onClick: () => setEditing(true) } : {})}
        />
        <StatTile
          label="Assets"
          value={`${invoice.assets.length}${invoice.moreAssets ? "+" : ""}`}
          hint="Covered by this invoice"
        />
        <StatTile
          label="Stock items"
          value={`${invoice.stock.length}${invoice.moreStock ? "+" : ""}`}
          hint="Covered by this invoice"
        />
        <StatTile
          label="File"
          value={<span className="text-lg">{isPdf ? "PDF" : isImage ? "Image" : "File"}</span>}
          tone={nothingLinked ? "warn" : undefined}
          hint={nothingLinked ? "Not linked to anything yet" : undefined}
        />
      </StatGrid>

      <InvoiceReview invoice={invoice} canWriteAssets={canWriteAssets} canWriteStock={canWriteStock} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Section title="Covers">
          <TableFrame>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead className="hidden sm:table-cell">Type</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {nothingLinked ? (
                  <TableMessage colSpan={3}>Nothing is linked to this invoice yet.</TableMessage>
                ) : (
                  <>
                    {invoice.assets.map((asset) => (
                      <TableRow
                        key={asset.id}
                        className="cursor-pointer"
                        onClick={() => void navigate({ to: "/assets/$assetId", params: { assetId: asset.id } })}
                      >
                        <TableCell>
                          <div className="font-medium">{asset.name}</div>
                          <div className="font-mono text-xs text-muted-foreground">{asset.assetTag}</div>
                        </TableCell>
                        <TableCell className="hidden sm:table-cell">
                          <ToneBadge tone="info">Asset</ToneBadge>
                        </TableCell>
                        <TableCell>
                          {canWriteAssets ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-8"
                              aria-label={`Unlink ${asset.assetTag}`}
                              disabled={busy}
                              onClick={(event) => {
                                event.stopPropagation();
                                void remove({ assetId: asset.id });
                              }}
                            >
                              <X />
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                    {invoice.stock.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div className="font-medium">{item.name}</div>
                          <div className="font-mono text-xs text-muted-foreground">{item.sku}</div>
                        </TableCell>
                        <TableCell className="hidden sm:table-cell">
                          <ToneBadge tone="good">Stock</ToneBadge>
                        </TableCell>
                        <TableCell>
                          {canWriteStock ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-8"
                              aria-label={`Unlink ${item.sku}`}
                              disabled={busy}
                              onClick={() => void remove({ stockItemId: item.id })}
                            >
                              <X />
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </>
                )}
              </TableBody>
            </Table>
          </TableFrame>
          {invoice.moreAssets || invoice.moreStock ? (
            <p className="text-sm text-muted-foreground">More items are linked than shown here.</p>
          ) : null}
        </Section>

        <Section title="Preview">
          {invoice.url && isPdf ? (
            <iframe
              title={`Invoice ${invoice.invoiceNumber ?? invoice.fileName}`}
              src={invoice.url}
              className="h-[36rem] w-full rounded-lg border bg-muted"
            />
          ) : invoice.url && isImage ? (
            <img src={invoice.url} alt={invoice.fileName} className="w-full rounded-lg border object-contain" />
          ) : (
            <p className="rounded-lg border px-4 py-10 text-center text-sm text-muted-foreground">No preview for this file.</p>
          )}
        </Section>
      </div>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invoice details</DialogTitle>
            <DialogDescription>What the invoice says. Leave a field blank to clear it.</DialogDescription>
          </DialogHeader>
          {editing ? <InvoiceDetailsForm invoice={invoice} onSaved={() => setEditing(false)} /> : null}
        </DialogContent>
      </Dialog>

      <Dialog open={linking} onOpenChange={setLinking}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Link items</DialogTitle>
            <DialogDescription>Search, then link. One invoice can cover many assets and stock items.</DialogDescription>
          </DialogHeader>
          <LinkPicker
            invoiceId={invoiceId as Id<"invoices">}
            linkedAssetIds={invoice.assets.map((row) => row.id)}
            linkedStockIds={invoice.stock.map((row) => row.id)}
            showAssets={canReadAssets && canWriteAssets}
            showStock={canReadStock && canWriteStock}
          />
        </DialogContent>
      </Dialog>
    </Page>
  );
}

function InvoiceDetailsForm({
  invoice,
  onSaved,
}: {
  invoice: {
    id: Id<"invoices">;
    amountMinor: number | null;
    currency: string | null;
    invoiceDate: number | null;
    vendor: string | null;
  };
  onSaved: () => void;
}) {
  const save = useMutation(api.invoices.setDetails);
  const [amount, setAmount] = useState(() => moneyDraft(invoice.amountMinor, invoice.currency));
  const [date, setDate] = useState(() => isoDate(invoice.invoiceDate));
  const [vendor, setVendor] = useState(invoice.vendor ?? "");
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const money = readMoney(amount, "Amount");
        if (!money.ok) {
          toast.error(money.error);
          return;
        }
        const invoiceDate = date ? utcDateMs(date) : null;
        if (invoiceDate === undefined) {
          toast.error("Invoice date is not a date.");
          return;
        }
        setBusy(true);
        void save({
          invoiceId: invoice.id,
          amountMinor: money.value?.minor ?? null,
          currency: money.value?.currency ?? null,
          invoiceDate,
          vendor: vendor.trim() || null,
        })
          .then(() => {
            toast.success("Invoice details saved.");
            onSaved();
          })
          .catch((error: unknown) => toast.error(readConvexError(error, "Could not save the invoice details.")))
          .finally(() => setBusy(false));
      }}
    >
      <MoneyFields id="invoice-amount" label="Total" value={amount} onChange={setAmount} placeholder="2598.00" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="invoice-date">Invoice date</FieldLabel>
          <Input id="invoice-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="invoice-vendor">Vendor</FieldLabel>
          <Input
            id="invoice-vendor"
            value={vendor}
            maxLength={120}
            autoComplete="off"
            onChange={(event) => setVendor(event.target.value)}
          />
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>
          Save
        </Button>
      </div>
    </form>
  );
}

function LinkPicker({
  invoiceId,
  linkedAssetIds,
  linkedStockIds,
  showAssets,
  showStock,
}: {
  invoiceId: Id<"invoices">;
  linkedAssetIds: string[];
  linkedStockIds: string[];
  showAssets: boolean;
  showStock: boolean;
}) {
  const link = useMutation(api.invoices.link);
  const [assetQuery, setAssetQuery] = useState("");
  const [stockQuery, setStockQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const assets = useQuery(
    api.assets.search,
    showAssets && assetQuery.trim() ? { query: assetQuery.trim(), includeArchived: false } : "skip",
  );
  const stock = useQuery(
    api.stock.search,
    showStock && stockQuery.trim() ? { query: stockQuery.trim(), includeArchived: false } : "skip",
  );

  async function run(target: { assetId: Id<"assets"> } | { stockItemId: Id<"stockItems"> }) {
    setBusy(true);
    try {
      const result = await link({ invoiceId, ...target });
      toast.success(result.alreadyLinked ? "Already linked to this invoice." : "Linked.");
    } catch (error) {
      toast.error(readConvexError(error, "Could not link the invoice."));
    } finally {
      setBusy(false);
    }
  }

  const results = (
    rows: Array<{ id: string; code: string; name: string; linked: boolean; onLink: () => void }> | undefined,
    query: string,
    noun: string,
  ) =>
    !query.trim() ? null : rows === undefined ? (
      <p className="text-sm text-muted-foreground">Searching…</p>
    ) : rows.length === 0 ? (
      <p className="text-sm text-muted-foreground">No {noun} matches that search.</p>
    ) : (
      <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border text-sm">
        {rows.map((row) => (
          <li key={row.id} className="flex items-center gap-3 px-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{row.name}</div>
              <div className="font-mono text-xs text-muted-foreground">{row.code}</div>
            </div>
            {row.linked ? (
              <ToneBadge tone="good">Linked</ToneBadge>
            ) : (
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={row.onLink}>
                Link
              </Button>
            )}
          </li>
        ))}
      </ul>
    );

  const assetPane = (
    <div className="flex flex-col gap-3">
      <SearchInput value={assetQuery} onChange={setAssetQuery} placeholder="Asset tag, serial, or name" className="sm:max-w-none" />
      {results(
        assets?.assets.map((asset) => ({
          id: asset.id,
          code: asset.assetTag,
          name: asset.name,
          linked: linkedAssetIds.includes(asset.id),
          onLink: () => void run({ assetId: asset.id }),
        })),
        assetQuery,
        "asset",
      )}
    </div>
  );
  const stockPane = (
    <div className="flex flex-col gap-3">
      <SearchInput value={stockQuery} onChange={setStockQuery} placeholder="SKU or name" className="sm:max-w-none" />
      {results(
        stock?.items.map((item) => ({
          id: item.id,
          code: item.sku,
          name: item.name,
          linked: linkedStockIds.includes(item.id),
          onLink: () => void run({ stockItemId: item.id }),
        })),
        stockQuery,
        "stock item",
      )}
    </div>
  );

  if (showAssets && showStock) {
    return (
      <Tabs defaultValue="assets" className="gap-3">
        <TabsList>
          <TabsTrigger value="assets">Assets</TabsTrigger>
          <TabsTrigger value="stock">Stock</TabsTrigger>
        </TabsList>
        <TabsContent value="assets">{assetPane}</TabsContent>
        <TabsContent value="stock">{stockPane}</TabsContent>
      </Tabs>
    );
  }
  return showAssets ? assetPane : stockPane;
}
