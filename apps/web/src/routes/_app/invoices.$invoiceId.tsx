import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

export const Route = createFileRoute("/_app/invoices/$invoiceId")({
  head: () => ({ meta: [{ title: "Invoice · Nidus" }] }),
  component: InvoicePage,
});

function InvoicePage() {
  const { invoiceId } = Route.useParams();
  const access = useQuery(api.authz.getMyAccess, {});
  const invoice = useQuery(
    api.invoices.get,
    access ? { invoiceId: invoiceId as Id<"invoices"> } : "skip",
  );
  const link = useMutation(api.invoices.link);
  const unlink = useMutation(api.invoices.unlink);
  const [assetQuery, setAssetQuery] = useState("");
  const [stockQuery, setStockQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const canReadAssets = access?.permissions.includes("assets.read") ?? false;
  const canReadStock = access?.permissions.includes("inventory.read") ?? false;
  const canWriteAssets = access?.permissions.includes("assets.write") ?? false;
  const canWriteStock = access?.permissions.includes("inventory.write") ?? false;
  const showAssetPicker = canReadAssets && canWriteAssets;
  const showStockPicker = canReadStock && canWriteStock;
  const canLink = showAssetPicker || showStockPicker;
  const assets = useQuery(
    api.assets.search,
    showAssetPicker && assetQuery.trim() ? { query: assetQuery.trim(), includeArchived: false } : "skip",
  );
  const stock = useQuery(
    api.stock.search,
    showStockPicker && stockQuery.trim() ? { query: stockQuery.trim(), includeArchived: false } : "skip",
  );

  async function linkAsset(assetId: Id<"assets">) {
    setBusy(true);
    try {
      const result = await link({ invoiceId: invoiceId as Id<"invoices">, assetId });
      toast.success(result.alreadyLinked ? "That asset is already linked to this invoice." : "Invoice linked to the asset.");
    } catch (error) {
      toast.error(readConvexError(error, "Could not link the invoice."));
    } finally {
      setBusy(false);
    }
  }

  async function linkStock(stockItemId: Id<"stockItems">) {
    setBusy(true);
    try {
      const result = await link({ invoiceId: invoiceId as Id<"invoices">, stockItemId });
      toast.success(result.alreadyLinked ? "That stock item is already linked to this invoice." : "Invoice linked to the stock item.");
    } catch (error) {
      toast.error(readConvexError(error, "Could not link the invoice."));
    } finally {
      setBusy(false);
    }
  }

  async function unlinkAsset(assetId: Id<"assets">) {
    setBusy(true);
    try {
      await unlink({ invoiceId: invoiceId as Id<"invoices">, assetId });
      toast.success("Unlinked. The invoice stays in the library.");
    } catch (error) {
      toast.error(readConvexError(error, "Could not unlink the invoice."));
    } finally {
      setBusy(false);
    }
  }

  async function unlinkStock(stockItemId: Id<"stockItems">) {
    setBusy(true);
    try {
      await unlink({ invoiceId: invoiceId as Id<"invoices">, stockItemId });
      toast.success("Unlinked. The invoice stays in the library.");
    } catch (error) {
      toast.error(readConvexError(error, "Could not unlink the invoice."));
    } finally {
      setBusy(false);
    }
  }

  if (invoice === undefined) {
    return <p className="text-sm text-muted-foreground">Loading invoice…</p>;
  }
  if (invoice === null) {
    return (
      <div className="flex flex-col gap-3">
        <Link to="/invoices" className="text-sm text-muted-foreground underline">
          Invoices
        </Link>
        <p className="text-sm text-muted-foreground">This invoice was not found in your company.</p>
      </div>
    );
  }

  const nothingLinked = invoice.assets.length === 0 && invoice.stock.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link to="/invoices" className="text-sm text-muted-foreground underline">
          Invoices
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{invoice.invoiceNumber ?? "No number"}</h1>
        <p className="text-sm text-muted-foreground">
          {invoice.url ? (
            <a href={invoice.url} target="_blank" rel="noreferrer" className="underline">
              {invoice.fileName}
            </a>
          ) : (
            invoice.fileName
          )}
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Linked</CardTitle>
          <CardDescription>Assets and stock covered by this invoice.</CardDescription>
        </CardHeader>
        <CardContent>
          {nothingLinked ? (
            <p className="text-sm text-muted-foreground">Nothing is linked to this invoice yet.</p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {invoice.assets.map((asset) => (
                <li key={asset.id} className="flex flex-wrap items-center gap-2">
                  <Link to="/assets/$assetId" params={{ assetId: asset.id }} className="font-mono underline">
                    {asset.assetTag}
                  </Link>
                  <span>{asset.name}</span>
                  {canWriteAssets ? (
                    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void unlinkAsset(asset.id)}>
                      Unlink
                    </Button>
                  ) : null}
                </li>
              ))}
              {invoice.moreAssets ? <li className="text-muted-foreground">More assets are linked.</li> : null}
              {invoice.stock.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-mono">{item.sku}</span>
                  <span>{item.name}</span>
                  {canWriteStock ? (
                    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void unlinkStock(item.id)}>
                      Unlink
                    </Button>
                  ) : null}
                </li>
              ))}
              {invoice.moreStock ? <li className="text-muted-foreground">More stock items are linked.</li> : null}
            </ul>
          )}
        </CardContent>
      </Card>
      {canLink ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {showAssetPicker && showStockPicker ? "Link assets and stock" : showStockPicker ? "Link stock" : "Link an asset"}
            </CardTitle>
            <CardDescription>Search, then link. You can attach several records to this invoice.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {showAssetPicker ? (
              <div className="flex flex-col gap-2">
                <Field className="max-w-md">
                  <FieldLabel htmlFor="invoice-asset-search">Asset</FieldLabel>
                  <Input
                    id="invoice-asset-search"
                    value={assetQuery}
                    onChange={(event) => setAssetQuery(event.target.value)}
                    placeholder="Asset tag or name"
                  />
                </Field>
                {assetQuery.trim() ? (
                  assets === undefined ? (
                    <p className="text-sm text-muted-foreground">Searching assets…</p>
                  ) : assets.assets.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No asset matches that search.</p>
                  ) : (
                    <ul className="flex flex-col gap-2 text-sm">
                      {assets.assets.map((asset) => {
                        const linked = invoice.assets.some((row) => row.id === asset.id);
                        return (
                          <li key={asset.id} className="flex flex-wrap items-center gap-2">
                            <span className="font-mono">{asset.assetTag}</span>
                            <span>{asset.name}</span>
                            {linked ? (
                              <span className="text-muted-foreground">Linked</span>
                            ) : (
                              <Button type="button" size="sm" disabled={busy} onClick={() => void linkAsset(asset.id)}>
                                Link
                              </Button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )
                ) : null}
              </div>
            ) : null}
            {showStockPicker ? (
              <div className="flex flex-col gap-2">
                <Field className="max-w-md">
                  <FieldLabel htmlFor="invoice-stock-search">Stock</FieldLabel>
                  <Input
                    id="invoice-stock-search"
                    value={stockQuery}
                    onChange={(event) => setStockQuery(event.target.value)}
                    placeholder="SKU or name"
                  />
                </Field>
                {stockQuery.trim() ? (
                  stock === undefined ? (
                    <p className="text-sm text-muted-foreground">Searching stock…</p>
                  ) : stock.items.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No stock item matches that search.</p>
                  ) : (
                    <ul className="flex flex-col gap-2 text-sm">
                      {stock.items.map((item) => {
                        const linked = invoice.stock.some((row) => row.id === item.id);
                        return (
                          <li key={item.id} className="flex flex-wrap items-center gap-2">
                            <span className="font-mono">{item.sku}</span>
                            <span>{item.name}</span>
                            {linked ? (
                              <span className="text-muted-foreground">Linked</span>
                            ) : (
                              <Button type="button" size="sm" disabled={busy} onClick={() => void linkStock(item.id)}>
                                Link
                              </Button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )
                ) : null}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
