import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { readConvexError } from "@itam/shared";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { invoiceFileError, invoiceFileType, invoiceSaveMessage, postInvoiceFile, prepareInvoiceFile, INVOICE_ACCEPT } from "~/lib/invoice-file";
import { BlockSkeleton } from "~/components/loading";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { FilePicker } from "~/components/file-picker";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import { useFeature } from "~/lib/features";

/** Hidden while the invoices module is off (#86). */
export function AssetInvoices(props: Parameters<typeof AssetInvoicesGated>[0]) {
  const on = useFeature("invoices");
  if (!on) return null;
  return <AssetInvoicesGated {...props} />;
}

function AssetInvoicesGated({
  assetId,
  stockItemId,
  canWrite,
}: {
  assetId?: Id<"assets">;
  stockItemId?: Id<"stockItems">;
  canWrite: boolean;
}) {
  const forAsset = useQuery(api.invoices.listForAsset, assetId ? { assetId } : "skip");
  const forStock = useQuery(api.invoices.listForStock, stockItemId ? { stockItemId } : "skip");
  const listed = assetId ? forAsset : forStock;
  const generateUploadUrl = useMutation(api.invoices.generateUploadUrl);
  const save = useMutation(api.invoices.save);
  const link = useMutation(api.invoices.link);
  const unlink = useMutation(api.invoices.unlink);
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<"upload" | "link" | "unlink" | null>(null);
  const found = useQuery(api.invoices.search, search.trim() ? { query: search.trim() } : "skip");
  const subject = stockItemId ? "stock item" : "asset";
  const prefix = stockItemId ? "stock-invoice" : "asset-invoice";

  async function upload(event: FormEvent) {
    event.preventDefault();
    if (!file) {
      toast.error("Choose an invoice file.");
      return;
    }
    const problem = invoiceFileError(file);
    if (problem) {
      toast.error(problem);
      return;
    }
    const contentType = invoiceFileType(file);
    if (!contentType) {
      toast.error("Invoices must be a PDF or an image (JPEG, PNG, or WebP).");
      return;
    }
    setBusy("upload");
    try {
      const { uploadUrl } = await generateUploadUrl({});
      const ready = await prepareInvoiceFile(file);
      const storageId = await postInvoiceFile(ready, uploadUrl);
      const result = await save({
        storageId,
        fileName: ready.name,
        contentType: invoiceFileType(ready) ?? contentType,
        ...(assetId ? { assetId } : {}),
        ...(stockItemId ? { stockItemId } : {}),
        ...(invoiceNumber.trim() ? { invoiceNumber: invoiceNumber.trim() } : {}),
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setFile(null);
      setFileKey((current) => current + 1);
      setInvoiceNumber("");
      toast.success(invoiceSaveMessage(result, subject));
    } catch (error) {
      toast.error(readConvexError(error, "Invoice upload failed."));
    } finally {
      setBusy(null);
    }
  }

  async function linkInvoice(invoiceId: Id<"invoices">) {
    setBusy("link");
    try {
      const result = await link({
        invoiceId,
        ...(assetId ? { assetId } : {}),
        ...(stockItemId ? { stockItemId } : {}),
      });
      toast.success(result.alreadyLinked ? `This ${subject} is already linked to that invoice.` : "Invoice linked.");
    } catch (error) {
      toast.error(readConvexError(error, "Could not link the invoice."));
    } finally {
      setBusy(null);
    }
  }

  async function unlinkInvoice(invoiceId: Id<"invoices">) {
    setBusy("unlink");
    try {
      await unlink({
        invoiceId,
        ...(assetId ? { assetId } : {}),
        ...(stockItemId ? { stockItemId } : {}),
      });
      toast.success("Invoice unlinked. The file stays in Invoices.");
    } catch (error) {
      toast.error(readConvexError(error, "Could not unlink the invoice."));
    } finally {
      setBusy(null);
    }
  }

  const linkedIds = new Set((listed?.invoices ?? []).map((invoice) => invoice.id));

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-sm font-medium">Invoices</h2>
          <p className="text-sm text-muted-foreground">One invoice can cover many assets and stock items. The file is stored once.</p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link to="/invoices">All invoices</Link>
        </Button>
      </div>
      <div className="rounded-lg border p-4 flex flex-col gap-4">
        {listed === undefined ? (
          <BlockSkeleton bordered={false} lines={2} label="Loading invoices…" />
        ) : listed.invoices.length === 0 ? (
          <p className="text-sm text-muted-foreground">No invoice is linked to this {subject} yet.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {listed.invoices.map((invoice) => (
              <li key={invoice.id} className="flex flex-wrap items-center gap-2 border-b pb-2">
                <Link to="/invoices/$invoiceId" params={{ invoiceId: invoice.id }} className="font-medium underline">
                  {invoice.invoiceNumber ?? "No number"}
                </Link>
                {invoice.url ? (
                  <a href={invoice.url} target="_blank" rel="noreferrer" className="underline">
                    {invoice.fileName}
                  </a>
                ) : (
                  <span>{invoice.fileName}</span>
                )}
                {canWrite ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => void unlinkInvoice(invoice.id)}
                  >
                    Unlink
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {canWrite ? (
          <>
            <form className="grid gap-3 md:grid-cols-[1fr_12rem_auto] md:items-end" onSubmit={(event) => void upload(event)}>
              <Field>
                <FieldLabel htmlFor={`${prefix}-file`}>Upload invoice</FieldLabel>
                <FilePicker
                  key={fileKey}
                  id={`${prefix}-file`}
                  accept={INVOICE_ACCEPT}
                  buttonLabel="Choose invoice file"
                  hint="PDF, JPEG, PNG, or WebP, up to 25 MB."
                  fileName={file?.name ?? null}
                  onFile={setFile}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${prefix}-number`}>Invoice number</FieldLabel>
                <Input
                  id={`${prefix}-number`}
                  value={invoiceNumber}
                  onChange={(event) => setInvoiceNumber(event.target.value)}
                  placeholder="INV-1042"
                  autoComplete="off"
                />
              </Field>
              <Button type="submit" disabled={busy !== null}>
                {busy === "upload" ? <Spinner /> : null}
                Upload
              </Button>
            </form>
            <Field>
              <FieldLabel htmlFor={`${prefix}-search`}>Search invoices</FieldLabel>
              <Input
                id={`${prefix}-search`}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Number, file name, asset tag, or SKU"
              />
            </Field>
            {search.trim() ? (
              found === undefined ? (
                <p className="text-sm text-muted-foreground">Searching…</p>
              ) : found.invoices.length === 0 ? (
                <p className="text-sm text-muted-foreground">No invoice matches that search.</p>
              ) : (
                <ul className="flex flex-col gap-2 text-sm">
                  {found.invoices.map((invoice) => {
                    const linked = linkedIds.has(invoice.id);
                    return (
                      <li key={invoice.id} className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{invoice.invoiceNumber ?? "No number"}</span>
                        <span className="text-muted-foreground">{invoice.fileName}</span>
                        {linked ? (
                          <span className="text-muted-foreground">Linked</span>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy !== null}
                            onClick={() => void linkInvoice(invoice.id)}
                          >
                            Link
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}
