import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Picker } from "@expo/ui";
import { useConvex } from "convex/react";
import * as Crypto from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { SheetHeader } from "~/components/sheet";
import { ActionRow, ErrorNote, Field, FormScreen, Loading, NavRow, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";
import { whole } from "~/lib/format";

/** Receive new stock into this location, or move it here from another one. */
export default function AddStockHereSheet() {
  const { locationId } = useLocalSearchParams<{ locationId: string }>();
  const router = useRouter();
  const convex = useConvex();
  const all = useLive(api.locations.list, {});
  const move = useMutation(api.stock.move);
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<{ id: string; name: string; sku: string; isArchived: boolean }[]>([]);
  const [itemId, setItemId] = useState<string | null>(null);
  const [fromId, setFromId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const item = useLive(api.stock.get, itemId ? { stockItemId: itemId as Id<"stockItems"> } : "skip");
  const idempotencyKey = useMemo(() => `app-${Crypto.randomUUID()}`, [itemId]);
  const location = all.data?.locations.find((row) => row.id === locationId);

  useEffect(() => {
    const query = term.trim();
    if (!query) return setResults([]);
    let cancelled = false;
    const timer = setTimeout(() => {
      void convex
        .query(api.stock.search, { query })
        .then((list) => !cancelled && setResults(list.items.filter((row) => !row.isArchived).slice(0, 20)))
        .catch(() => undefined);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, convex]);

  if (!location) return <Loading />;
  const count = Number.parseInt(quantity, 10) || 0;
  const sources = (item.data?.balances ?? []).filter((b) => b.locationId !== locationId && b.quantity > 0);

  return (
    <>
      <SheetHeader
        title={`Add stock to ${location.name}`}
        confirm={fromId ? "Move" : "Receive"}
        busy={busy}
        disabled={!itemId || count < 1}
        onConfirm={() =>
          void (async () => {
            if (!itemId) return;
            setBusy(true);
            try {
              await move({
                stockItemId: itemId as Id<"stockItems">,
                movementType: fromId ? "transfer" : "receipt",
                quantity: count,
                fromLocationId: (fromId || undefined) as Id<"locations"> | undefined,
                toLocationId: locationId as Id<"locations">,
                idempotencyKey,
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
        {itemId && item.data ? (
          <>
            <Section>
              <NavRow title={item.data.name} value={item.data.sku} />
              <ActionRow
                label="Choose another item"
                onPress={() => {
                  setItemId(null);
                  setFromId("");
                }}
              />
            </Section>
            <Section>
              <Picker selectedValue={fromId} onValueChange={(value) => setFromId(String(value))}>
                <Picker.Item label="From: new stock (receipt)" value="" />
                {sources.map((balance) => (
                  <Picker.Item key={balance.locationId} label={`From: ${balance.locationName ?? "Another location"} (${whole(balance.quantity)})`} value={balance.locationId} />
                ))}
              </Picker>
              <Field label="Quantity" defaultValue="1" keyboardType="number-pad" onChangeText={setQuantity} />
              {sources.length === 0 ? (
                <SectionFooter>
                  <Note>None of this item is on hand anywhere else, so it can only be received.</Note>
                </SectionFooter>
              ) : null}
            </Section>
          </>
        ) : itemId ? (
          <Section>
            <NavRow title="Loading…" />
          </Section>
        ) : (
          <Section title="Stock item">
            <Field placeholder="SKU or name" autoCapitalize="none" autoCorrect={false} onChangeText={setTerm} autoFocus />
            {results.map((row) => (
              <NavRow key={row.id} title={row.name} value={row.sku} onPress={() => setItemId(row.id)} />
            ))}
          </Section>
        )}
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
