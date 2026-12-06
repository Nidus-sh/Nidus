import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { SheetHeader } from "~/components/sheet";
import { Field, FormScreen, NavRow, Section } from "~/components/ui";
import { useLive, useMutation, useRun } from "~/lib/data";
import { deliverPick } from "~/lib/pick-bus";

/** Choose a stock item: links it to an invoice (`purpose=invoice`) or returns it to the opener. */
export default function StockPickerSheet() {
  const params = useLocalSearchParams<{ purpose?: string; invoiceId?: string }>();
  const router = useRouter();
  const link = useMutation(api.invoices.link);
  const { run } = useRun();
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(term.trim()), 250);
    return () => clearTimeout(timer);
  }, [term]);
  const all = useLive(api.stock.list, debounced ? "skip" : {});
  const found = useLive(api.stock.search, debounced ? { query: debounced } : "skip");
  const items = (debounced ? found.data?.items : all.data?.items) ?? [];
  useEffect(() => () => deliverPick(null), []);
  return (
    <>
      <SheetHeader title="Choose stock item" />
      <FormScreen>
        <Section>
          <Field placeholder="SKU or name" autoCapitalize="none" autoCorrect={false} onChangeText={setTerm} autoFocus />
          {items
            .filter((item) => !item.isArchived)
            .slice(0, 50)
            .map((item) => (
              <NavRow
                key={item.id}
                title={item.name}
                value={item.sku}
                onPress={() => {
                  if (params.purpose === "invoice" && params.invoiceId) {
                    void run(async () => {
                      await link({ invoiceId: params.invoiceId as Id<"invoices">, stockItemId: item.id });
                      router.back();
                    });
                    return;
                  }
                  deliverPick({ id: item.id, name: item.name, sku: item.sku });
                  router.back();
                }}
              />
            ))}
        </Section>
      </FormScreen>
    </>
  );
}
