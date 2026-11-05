import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute, Link, Outlet, useMatch } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { invoiceFileError, invoiceFileType, invoiceSaveMessage, postInvoiceFile, INVOICE_ACCEPT } from "~/lib/invoice-file";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";

export const Route = createFileRoute("/_app/invoices")({
  head: () => ({ meta: [{ title: "Invoices · Nidus" }] }),
  component: InvoicesPage,
});

function InvoicesPage() {
  const detail = useMatch({ from: "/_app/invoices/$invoiceId", shouldThrow: false });
  if (detail) {
    return <Outlet />;
  }
  return <InvoicesList />;
}

function InvoicesList() {
  const access = useQuery(api.authz.getMyAccess, {});
  const [query, setQuery] = useState("");
  const listed = useQuery(api.invoices.search, access ? { query } : "skip");
  const generateUploadUrl = useMutation(api.invoices.generateUploadUrl);
  const save = useMutation(api.invoices.save);
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const canUpload = access?.permissions.some((permission) => permission === "assets.write" || permission === "inventory.write") ?? false;

  async function upload(event: FormEvent) {
    event.preventDefault();
    if (!file) {
      toast.error("Choose an invoice file.");
      return;
    }
    const problem = invoiceFileError(file);
    const contentType = invoiceFileType(file);
    if (problem || !contentType) {
      toast.error(problem ?? "Invoices must be a PDF or an image (JPEG, PNG, or WebP).");
      return;
    }
    setBusy(true);
    try {
      const { uploadUrl } = await generateUploadUrl({});
      const storageId = await postInvoiceFile(file, uploadUrl);
      const result = await save({
        storageId,
        fileName: file.name,
        contentType,
        ...(invoiceNumber.trim() ? { invoiceNumber: invoiceNumber.trim() } : {}),
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setFile(null);
      setFileKey((current) => current + 1);
      setInvoiceNumber("");
      toast.success(invoiceSaveMessage(result));
    } catch (error) {
      toast.error(readConvexError(error, "Invoice upload failed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Invoices</h1>
        <p className="text-sm text-muted-foreground">
          One invoice can cover many assets and stock items. Uploading the same file or the same invoice number links the invoice that is already on file.
        </p>
      </div>
      {canUpload ? (
        <Card>
          <CardHeader>
            <CardTitle>Upload</CardTitle>
            <CardDescription>PDF, JPEG, PNG, or WebP, up to 25 MB. The invoice number is optional.</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="grid gap-3 md:grid-cols-[1fr_12rem_auto] md:items-end" onSubmit={(event) => void upload(event)}>
              <Field>
                <FieldLabel htmlFor="invoice-file">Invoice file</FieldLabel>
                <Input
                  key={fileKey}
                  id="invoice-file"
                  type="file"
                  accept={INVOICE_ACCEPT}
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="invoice-number">Invoice number</FieldLabel>
                <Input
                  id="invoice-number"
                  value={invoiceNumber}
                  onChange={(event) => setInvoiceNumber(event.target.value)}
                  placeholder="INV-1042"
                  autoComplete="off"
                />
              </Field>
              <Button type="submit" disabled={busy}>
                {busy ? <Spinner /> : null}
                Upload
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
      <Field className="max-w-md">
        <FieldLabel htmlFor="invoice-search">Search</FieldLabel>
        <Input
          id="invoice-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Invoice number, file name, asset tag, or SKU"
        />
      </Field>
      {listed === undefined ? (
        <p className="text-sm text-muted-foreground">Loading invoices…</p>
      ) : listed.invoices.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {query.trim() ? "No invoice matches that search." : "No invoices yet. Upload one to start the library."}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Invoice</TableHead>
              <TableHead>File</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {listed.invoices.map((invoice) => (
              <TableRow key={invoice.id}>
                <TableCell>
                  <Link to="/invoices/$invoiceId" params={{ invoiceId: invoice.id }} className="font-medium underline">
                    {invoice.invoiceNumber ?? "No number"}
                  </Link>
                </TableCell>
                <TableCell>
                  {invoice.url ? (
                    <a href={invoice.url} target="_blank" rel="noreferrer" className="underline">
                      {invoice.fileName}
                    </a>
                  ) : (
                    invoice.fileName
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {listed?.capped ? (
        <p className="text-sm text-muted-foreground">Showing the first matches. Search to narrow the list.</p>
      ) : null}
    </div>
  );
}
