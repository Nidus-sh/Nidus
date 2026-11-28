import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Row } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { DateRow } from "~/components/date-row";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, Loading, Section } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";
import { localDayFromUtc, minorToInput, parseMoneyToMinor, utcMidnight } from "~/lib/format";

/** Vendor, date and amount of an invoice. */
export default function InvoiceDetailsSheet() {
  const { invoiceId } = useLocalSearchParams<{ invoiceId: string }>();
  const invoice = useLive(api.invoices.get, { invoiceId: invoiceId as Id<"invoices"> });
  if (!invoice.data) return <Loading />;
  return <DetailsForm invoice={invoice.data} />;
}

function DetailsForm({ invoice }: { invoice: { id: Id<"invoices">; vendor: string | null; invoiceDate: number | null; amountMinor: number | null; currency: string | null } }) {
  const router = useRouter();
  const setDetails = useMutation(api.invoices.setDetails);
  const [vendor, setVendor] = useState(invoice.vendor ?? "");
  const [date, setDate] = useState<Date | null>(invoice.invoiceDate ? localDayFromUtc(invoice.invoiceDate) : null);
  const [amount, setAmount] = useState(minorToInput(invoice.amountMinor));
  const [currency, setCurrency] = useState(invoice.currency ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <SheetHeader
        title="Invoice details"
        confirm="Save"
        busy={busy}
        onConfirm={() =>
          void (async () => {
            setBusy(true);
            setError(null);
            try {
              let minor: number | null = null;
              if (amount.trim()) {
                minor = parseMoneyToMinor(amount);
                if (minor == null || minor < 0) throw new Error("Enter the amount as a number.");
              }
              const code = (currency.trim() || "USD").toUpperCase();
              if (minor != null && code.length !== 3) throw new Error("Currency must be a 3-letter code, like USD.");
              await setDetails({
                invoiceId: invoice.id,
                amountMinor: minor,
                currency: minor == null ? null : code,
                invoiceDate: date ? utcMidnight(date) : null,
                vendor: vendor.trim() || null,
              });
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
          <Field label="Vendor" defaultValue={vendor} onChangeText={setVendor} />
          <DateRow title="Invoice date" value={date} onChange={setDate} />
          <Row spacing={8} alignment="center">
            <Field label="Amount" placeholder="0.00" defaultValue={amount} keyboardType="decimal-pad" onChangeText={setAmount} />
            <Field placeholder="USD" defaultValue={currency} autoCapitalize="characters" maxLength={3} onChangeText={setCurrency} />
          </Row>
        </Section>
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
