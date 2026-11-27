import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, Loading, Section } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";

/** Rename an invoice's file or change its number. */
export default function InvoiceNameSheet() {
  const { invoiceId } = useLocalSearchParams<{ invoiceId: string }>();
  const router = useRouter();
  const invoice = useLive(api.invoices.get, { invoiceId: invoiceId as Id<"invoices"> });
  const update = useMutation(api.invoices.update);
  const [fileName, setFileName] = useState<string | null>(null);
  const [number, setNumber] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!invoice.data) return <Loading />;
  const name = fileName ?? invoice.data.fileName;
  return (
    <>
      <SheetHeader
        title="Rename or renumber"
        confirm="Save"
        busy={busy}
        disabled={!name.trim()}
        onConfirm={() =>
          void (async () => {
            setBusy(true);
            try {
              const nextNumber = number ?? invoice.data!.invoiceNumber ?? "";
              await update({ invoiceId: invoiceId as Id<"invoices">, fileName: name.trim(), invoiceNumber: nextNumber.trim() || null });
              router.back();
            } catch (caught) {
              setError(errorMessage(caught));
            } finally {
              setBusy(false);
            }
          })()
        }
      />
      <FormScreen>
        <Section>
          <Field label="File name" defaultValue={invoice.data.fileName} onChangeText={setFileName} />
          <Field label="Invoice number" placeholder="None" defaultValue={invoice.data.invoiceNumber ?? ""} autoCorrect={false} onChangeText={setNumber} />
        </Section>
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
