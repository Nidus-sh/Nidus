import { api } from "@itam/convex/api";
import { RECEIPT_STATUS_LABELS, formatMinor } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { CheckCircle2, Download, ShieldAlert } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { BrandLockup } from "~/components/brand-mark";
import { formatDate } from "~/components/page-kit";
import { ReceiptSignForm, saveBase64Pdf } from "~/components/receipts";
import { Button } from "~/components/ui/button";
import { ThemeToggle } from "~/components/theme-toggle";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";

/**
 * The page behind an emailed receipt link (#74). No sign-in: the private
 * token in the link is what lets the person see and sign their receipt.
 */
export const Route = createFileRoute("/sign-receipt")({
  validateSearch: (search: Record<string, unknown>): { token?: string } =>
    typeof search.token === "string" ? { token: search.token } : {},
  head: () => ({
    meta: [
      { title: "Sign your receipt · Nidus" },
      { name: "robots", content: "noindex" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: SignReceiptPage,
});

type Opened = Extract<FunctionReturnType<typeof api.receipts.byLink>, { state: "ok" }>;

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-6 px-4 py-10">
      <div className="flex items-center justify-between">
        <BrandLockup />
        <ThemeToggle />
      </div>
      {children}
    </main>
  );
}

function SignReceiptPage() {
  const { token } = Route.useSearch();
  const receipt = useQuery(api.receipts.byLink, token ? { token } : "skip");
  const sign = useMutation(api.receipts.signByLink);
  const decline = useMutation(api.receipts.declineByLink);

  if (!token || receipt?.state === "invalid") {
    return (
      <Shell>
        <Alert variant="destructive">
          <ShieldAlert />
          <AlertTitle>This link does not work</AlertTitle>
          <AlertDescription>
            It may have been replaced by a newer email, or copied incompletely. Use the newest email from IT, or ask them to send it
            again.
          </AlertDescription>
        </Alert>
      </Shell>
    );
  }
  if (receipt === undefined) {
    return (
      <Shell>
        <p className="text-sm text-muted-foreground">Loading your receipt…</p>
      </Shell>
    );
  }

  return (
    <Shell>
      <header className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">{receipt.companyName}</p>
        <h1 className="text-2xl font-semibold">Receipt for {receipt.recipientName}</h1>
        <p className="text-sm text-muted-foreground">
          <span className="font-mono">{receipt.reference}</span> · sent {formatDate(receipt.requestedAt)}
          {receipt.requestedByName ? ` by ${receipt.requestedByName}` : ""}
        </p>
      </header>

      <StatusNotice receipt={receipt} token={token} />

      {receipt.note ? <p className="text-sm">{receipt.note}</p> : null}
      <PublicLines lines={receipt.lines} />

      {receipt.canSign ? (
        <ReceiptSignForm
          defaultName={receipt.recipientName}
          onSign={(input) => sign({ token, confirmed: true, ...input })}
          onDecline={(reason) => decline({ token, ...(reason ? { reason } : {}) })}
        />
      ) : null}

      <p className="text-xs text-muted-foreground">
        This page opened from a private link emailed{receipt.emailedTo ? ` to ${receipt.emailedTo}` : ""}. Do not share it.
      </p>
    </Shell>
  );
}

/** The signed PDF, while the emailed link works. The token is the only credential. */
function DownloadByLink({ token }: { token: string }) {
  const download = useAction(api.receipts.downloadSignedPdfByLink);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      const file = await download({ token });
      saveBase64Pdf(file.filename, file.base64);
    } catch {
      toast.error("Could not make the PDF. Check your email for the signed copy.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button type="button" variant="outline" size="sm" className="mt-2 w-fit" disabled={busy} onClick={() => void run()}>
      <Download />
      {busy ? "Preparing…" : "Download signed PDF"}
    </Button>
  );
}

function StatusNotice({ receipt, token }: { receipt: Opened; token: string }) {
  if (receipt.status === "signed") {
    return (
      <Alert>
        <CheckCircle2 />
        <AlertTitle>Signed. Thank you.</AlertTitle>
        <AlertDescription>
          Signed as {receipt.signerName ?? receipt.recipientName}
          {receipt.signedAt ? ` on ${new Date(receipt.signedAt).toLocaleString()}` : ""}.
          {receipt.emailedTo ? ` A signed copy was emailed to ${receipt.emailedTo}.` : ""}
          {receipt.canDownload ? <DownloadByLink token={token} /> : null}
        </AlertDescription>
      </Alert>
    );
  }
  if (receipt.status !== "pending") {
    return (
      <Alert>
        <AlertTitle>{RECEIPT_STATUS_LABELS[receipt.status]}</AlertTitle>
        <AlertDescription>
          {receipt.status === "superseded"
            ? "IT sent a newer receipt. Use the link in the newest email."
            : receipt.status === "declined"
              ? "You told IT something was wrong. They can send a corrected receipt."
              : "IT withdrew this receipt. There is nothing to sign."}
        </AlertDescription>
      </Alert>
    );
  }
  if (receipt.expired) {
    return (
      <Alert variant="destructive">
        <ShieldAlert />
        <AlertTitle>This link has expired</AlertTitle>
        <AlertDescription>Ask IT to send the receipt again.</AlertDescription>
      </Alert>
    );
  }
  if (receipt.changed) {
    return (
      <Alert>
        <AlertTitle>This receipt is out of date</AlertTitle>
        <AlertDescription>Some items changed after IT sent it. IT needs to send you a new one before you can sign.</AlertDescription>
      </Alert>
    );
  }
  if (!receipt.canSign) {
    return (
      <Alert variant="destructive">
        <ShieldAlert />
        <AlertTitle>This receipt cannot be signed</AlertTitle>
        <AlertDescription>It failed its integrity check. Ask IT to send it again.</AlertDescription>
      </Alert>
    );
  }
  return null;
}

function PublicLines({ lines }: { lines: Opened["lines"] }) {
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Item</TableHead>
            <TableHead className="text-right">Qty</TableHead>
            <TableHead className="hidden text-right sm:table-cell">Value</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((line, index) => (
            <TableRow key={index}>
              <TableCell className="whitespace-normal">
                <div className="font-medium">{line.name}</div>
                <div className="font-mono text-xs text-muted-foreground">
                  {line.code}
                  {line.serial ? ` · SN ${line.serial}` : ""}
                  {line.issuedAt ? ` · issued ${formatDate(line.issuedAt)}` : ""}
                </div>
                {line.invoices.length > 0 ? (
                  <div className="text-xs text-muted-foreground">
                    Invoice{" "}
                    {line.invoices
                      .map((invoice) => [invoice.invoiceNumber, invoice.vendor].filter(Boolean).join(" · ") || "on file")
                      .join(", ")}
                  </div>
                ) : null}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {line.quantity}
                {line.unit ? ` ${line.unit}` : ""}
              </TableCell>
              <TableCell className="hidden text-right tabular-nums sm:table-cell">
                {line.unitCostMinor !== null && line.currency ? formatMinor(line.unitCostMinor * line.quantity, line.currency) : "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
