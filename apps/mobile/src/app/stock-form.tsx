import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { ASSET_CONDITION_LABELS, ASSET_CONDITIONS, type AssetCondition } from "@itam/shared";
import { Picker, Row } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { cleanExtras, type ExtraRow, ExtraFieldsEditor } from "~/components/extra-fields";
import { SheetHeader } from "~/components/sheet";
import { ActionRow, ErrorNote, Field, FormScreen, Loading, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";
import { routes } from "~/lib/routes";
import { pickCode } from "~/lib/scan-bus";

/** New stock item, or Edit (`?id=`). */
export default function StockFormSheet() {
  const params = useLocalSearchParams<{ id?: string }>();
  const existing = useLive(api.stock.get, params.id ? { stockItemId: params.id as Id<"stockItems"> } : "skip");
  if (params.id && !existing.data) return <Loading />;
  return <StockForm existing={existing.data ?? null} />;
}

type Stock = NonNullable<ReturnType<typeof useLive<typeof api.stock.get>>["data"]>;

function StockForm({ existing }: { existing: Stock | null }) {
  const router = useRouter();
  const categories = useLive(api.categories.list, {});
  const create = useMutation(api.stock.create);
  const update = useMutation(api.stock.update);
  const [formKey, setFormKey] = useState(0);
  const [sku, setSku] = useState("");
  const [name, setName] = useState(existing?.name ?? "");
  const [unit, setUnit] = useState(existing?.unit ?? "each");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [categoryId, setCategoryId] = useState<string>(existing?.categoryId ?? "");
  const [condition, setCondition] = useState<AssetCondition | "">(existing?.condition ?? "");
  const [reorder, setReorder] = useState("");
  const [extras, setExtras] = useState<ExtraRow[]>(existing?.extraFields.map((f) => ({ label: f.label, value: f.value })) ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choices = (categories.data?.categories ?? []).filter((c) => c.kind !== "asset" && (!c.isArchived || c.id === categoryId));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      if (existing) {
        await update({
          stockItemId: existing.id,
          name: name.trim(),
          unit: unit.trim() || undefined,
          description: description.trim() || undefined,
          categoryId: (categoryId || undefined) as Id<"categories"> | undefined,
          condition: condition || undefined,
          extraFields: cleanExtras(extras),
        });
        router.back();
      } else {
        let reorderPoint: number | undefined;
        if (reorder.trim()) {
          const value = Number(reorder);
          if (!Number.isInteger(value) || value < 0) throw new Error("Reorder point must be a whole number.");
          reorderPoint = value;
        }
        const { stockItemId } = await create({
          sku: sku.trim(),
          name: name.trim(),
          unit: unit.trim() || undefined,
          description: description.trim() || undefined,
          categoryId: (categoryId || undefined) as Id<"categories"> | undefined,
          condition: condition || undefined,
          reorderPoint,
          extraFields: cleanExtras(extras),
        });
        router.back();
        router.push(routes.stock(stockItemId));
      }
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SheetHeader
        title={existing ? `Edit ${existing.sku}` : "New stock item"}
        confirm={existing ? "Save" : "Create"}
        busy={busy}
        disabled={!name.trim() || (!existing && !sku.trim())}
        onConfirm={() => void save()}
      />
      <FormScreen key={formKey}>
        <Section>
          {!existing ? (
            <Row spacing={8} alignment="center">
              <Field placeholder="SKU" defaultValue={sku} autoCapitalize="characters" autoCorrect={false} onChangeText={setSku} />
              <ActionRow
                icon="scan"
                label="Scan"
                onPress={() =>
                  void pickCode(router, "Scan SKU").then((code) => {
                    if (!code) return;
                    setSku(code.startsWith("SKU:") ? code.slice(4) : code);
                    setFormKey((key) => key + 1);
                  })
                }
              />
            </Row>
          ) : null}
          <Field placeholder="Name" defaultValue={name} onChangeText={setName} />
          <Field label="Unit" defaultValue={unit} onChangeText={setUnit} />
          <Picker selectedValue={categoryId} onValueChange={(value) => setCategoryId(String(value))}>
            <Picker.Item label="Category: none" value="" />
            {choices.map((c) => (
              <Picker.Item key={c.id} label={`Category: ${c.name}`} value={c.id} />
            ))}
          </Picker>
          <Picker selectedValue={condition} onValueChange={(value) => setCondition(value as AssetCondition | "")}>
            <Picker.Item label="Condition: not tracked" value="" />
            {ASSET_CONDITIONS.map((value) => (
              <Picker.Item key={value} label={`Condition: ${ASSET_CONDITION_LABELS[value]}`} value={value} />
            ))}
          </Picker>
        </Section>
        <Section>
          {!existing ? <Field label="Reorder point" placeholder="Company default" keyboardType="number-pad" onChangeText={setReorder} /> : null}
          <Field placeholder="Description" defaultValue={description} multiline onChangeText={setDescription} />
          {!existing ? (
            <SectionFooter>
              <Note>Receive stock from the item page once it exists.</Note>
            </SectionFooter>
          ) : null}
        </Section>
        <ExtraFieldsEditor rows={extras} onChange={setExtras} onRemove={() => setFormKey((key) => key + 1)} />
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
