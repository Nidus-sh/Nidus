import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import {
  ASSET_CONDITION_LABELS,
  ASSET_CONDITIONS,
  ASSET_OWNERSHIP,
  ASSET_OWNERSHIP_LABELS,
  ASSET_STATUS_LABELS,
  ASSET_STATUSES,
  type AssetCondition,
  type AssetOwnership,
  type AssetStatus,
} from "@itam/shared";
import { Picker, Row, Switch, Text } from "@expo/ui";
import { useConvex } from "convex/react";
import * as DocumentPicker from "expo-document-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Alert } from "react-native";
import { DateRow } from "~/components/date-row";
import { LocationPicker } from "~/components/pickers";
import { SheetHeader } from "~/components/sheet";
import { ActionRow, ErrorNote, Field, FormScreen, Loading, NavRow, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";
import { localDayFromUtc, minorToInput, parseMoneyToMinor, utcMidnight } from "~/lib/format";
import { INVOICE_MAX_BYTES, type PickedFile, uploadInvoice } from "~/lib/invoices";
import { routes } from "~/lib/routes";
import { pickCode } from "~/lib/scan-bus";
import { useSession } from "~/lib/session";
import { useTheme } from "~/lib/theme";

/** Statuses a person can pick; Assigned only comes from an assignment. */
const EDITABLE_STATUSES = ASSET_STATUSES.filter((status) => status !== "assigned");
const deviceCurrency = () => {
  try {
    return (Intl.NumberFormat().resolvedOptions() as { currency?: string }).currency ?? "USD";
  } catch {
    return "USD";
  }
};

type ExtraRow = { label: string; value: string };

/**
 * New asset (pull from inventory first, or standalone) and Edit asset.
 * `?id=` edits; `?stockItemId=`, `?tag=`, `?serial=` prefill a new one (scan, discovery).
 */
export default function AssetFormSheet() {
  const params = useLocalSearchParams<{ id?: string; stockItemId?: string; tag?: string; serial?: string }>();
  const editing = params.id ? (params.id as Id<"assets">) : null;
  const existing = useLive(api.assets.get, editing ? { assetId: editing } : "skip");
  if (editing && !existing.data) return <Loading />;
  return <AssetForm existing={existing.data ?? null} prefill={params} />;
}

type Existing = NonNullable<ReturnType<typeof useLive<typeof api.assets.get>>["data"]>;

function AssetForm({ existing, prefill }: { existing: Existing | null; prefill: { stockItemId?: string; tag?: string; serial?: string } }) {
  const router = useRouter();
  const convex = useConvex();
  const { can, has } = useSession();
  const theme = useTheme();
  const categories = useLive(api.categories.list, {});
  const stock = useLive(api.stock.list, existing ? "skip" : {});
  const create = useMutation(api.assets.create);
  const update = useMutation(api.assets.update);
  const createStock = useMutation(api.stock.create);

  const primarySerial = existing?.serials.find((serial) => serial.isPrimary)?.serialRaw ?? "";
  const [formKey, setFormKey] = useState(0);
  const [tag, setTag] = useState(existing?.assetTag ?? prefill.tag ?? "");
  const [name, setName] = useState(existing?.name ?? "");
  const [categoryId, setCategoryId] = useState<string | null>(existing?.categoryId ?? null);
  const [status, setStatus] = useState<AssetStatus>(existing?.status ?? "in_stock");
  const [condition, setCondition] = useState<AssetCondition>(existing?.condition ?? "good");
  const [locationId, setLocationId] = useState<string | null>(existing?.locationId ?? null);
  const [make, setMake] = useState(existing?.make ?? "");
  const [model, setModel] = useState(existing?.model ?? "");
  const [serial, setSerial] = useState(primarySerial || prefill.serial || "");
  const [vendor, setVendor] = useState(existing?.vendor ?? "");
  const [cost, setCost] = useState(minorToInput(existing?.purchaseCostMinor));
  const [currency, setCurrency] = useState(existing?.purchaseCurrency ?? "");
  const [costCenter, setCostCenter] = useState(existing?.costCenter ?? "");
  const [ownership, setOwnership] = useState<AssetOwnership>(existing?.ownership ?? "owned");
  const [purchaseDate, setPurchaseDate] = useState<Date | null>(existing?.purchaseDate ? localDayFromUtc(existing.purchaseDate) : null);
  const [warranty, setWarranty] = useState<Date | null>(existing?.warrantyExpiresAt ? localDayFromUtc(existing.warrantyExpiresAt) : null);
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [extras, setExtras] = useState<ExtraRow[]>(existing?.extraFields.map((f) => ({ label: f.label, value: f.value })) ?? []);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>(() => {
    const values: Record<string, string> = {};
    for (const value of existing?.customFields ?? []) values[value.key] = plain(value.valueJson);
    return values;
  });
  const [valuesCategory, setValuesCategory] = useState<string | null>(existing?.categoryId ?? null);
  const [invoiceFile, setInvoiceFile] = useState<PickedFile | null>(null);
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [stockItemId, setStockItemId] = useState<string | null>(null);
  const [standalone, setStandalone] = useState(false);
  const [creatingStock, setCreatingStock] = useState(false);
  const [stockSearch, setStockSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedStock = useLive(api.stock.get, stockItemId ? { stockItemId: stockItemId as Id<"stockItems"> } : "skip");
  const categoryDetail = useLive(api.categories.get, categoryId ? { categoryId: categoryId as Id<"categories"> } : "skip");
  const fields = (categoryDetail.data?.fields ?? []).filter((field) => !field.isArchived);

  const allCategories = categories.data?.categories ?? [];
  const assetCategories = allCategories.filter((c) => (c.kind === "asset" || c.kind === "both") && (!c.isArchived || c.id === categoryId));
  const stockItems = useMemo(() => {
    const eligible = new Set(allCategories.filter((c) => (c.kind === "asset" || c.kind === "both") && !c.isArchived).map((c) => c.id));
    const term = stockSearch.trim().toLowerCase();
    return (stock.data?.items ?? [])
      .filter((item) => item.categoryId && eligible.has(item.categoryId))
      .filter((item) => !term || item.name.toLowerCase().includes(term) || item.sku.toLowerCase().includes(term) || (item.categoryName ?? "").toLowerCase().includes(term));
  }, [stock.data, allCategories, stockSearch]);

  const held = existing
    ? existing.status === "assigned" || !!existing.assigneeId || !!existing.assigneePersonId || !!existing.assigneeLocationId
    : false;
  const statusChoices = held || status === "assigned" ? ASSET_STATUSES : EDITABLE_STATUSES;
  const defaultCurrency = existing?.purchaseCurrency ?? deviceCurrency();
  const showInventoryStep = !existing && !stockItemId && !standalone;

  // A category change starts its fields over, with the field defaults.
  useEffect(() => {
    if (categoryId !== valuesCategory) {
      setFieldValues({});
      setValuesCategory(categoryId);
    }
  }, [categoryId, valuesCategory]);
  useEffect(() => {
    if (!fields.length) return;
    setFieldValues((current) => {
      const next = { ...current };
      for (const field of fields) if (next[field.key] === undefined && field.defaultJson) next[field.key] = plain(field.defaultJson);
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryDetail.data]);
  // One asset category: pick it.
  useEffect(() => {
    if (!categoryId && assetCategories.length === 1) setCategoryId(assetCategories[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories.data]);
  // Opened with an inventory item (from stock or a scan).
  useEffect(() => {
    if (prefill.stockItemId && !existing) void pickStockItem(prefill.stockItemId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function pickStockItem(id: string) {
    setError(null);
    try {
      const detail = await convex.query(api.stock.get, { stockItemId: id as Id<"stockItems"> });
      const tags = await convex.query(api.stock.suggestAssetTags, { stockItemId: id as Id<"stockItems">, count: 1 }).catch(() => null);
      setStockItemId(id);
      if (!prefill.tag) setTag(tags?.[0] ?? "");
      setName(detail.name);
      const category = allCategories.find((c) => c.id === detail.categoryId && (c.kind === "asset" || c.kind === "both") && !c.isArchived);
      setCategoryId(category ? category.id : null);
      setCondition(detail.condition ?? "good");
      setCost(detail.unitCostMinor != null && detail.unitCurrency ? minorToInput(detail.unitCostMinor) : "");
      setCurrency(detail.unitCostMinor != null && detail.unitCurrency ? detail.unitCurrency : "");
      setLocationId(detail.balances.find((balance) => balance.quantity > 0)?.locationId ?? null);
      setFormKey((key) => key + 1);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }

  function startStandalone() {
    setStockItemId(null);
    setTag(prefill.tag ?? "");
    setName("");
    setCategoryId(null);
    setLocationId(null);
    setCondition("good");
    setCost("");
    setCurrency("");
    setError(null);
    setStandalone(true);
    setFormKey((key) => key + 1);
  }

  async function scanInto(target: "tag" | "serial") {
    const code = await pickCode(router, target === "tag" ? "Scan asset tag" : "Scan serial");
    if (!code) return;
    if (target === "tag") setTag(code);
    else setSerial(code);
    setFormKey((key) => key + 1);
  }

  async function pickInvoice() {
    const result = await DocumentPicker.getDocumentAsync({ type: ["application/pdf", "image/jpeg", "image/png", "image/webp"], copyToCacheDirectory: true });
    if (result.canceled) return;
    const file = result.assets[0];
    if ((file.size ?? 0) > INVOICE_MAX_BYTES) {
      setError("The invoice file is over 25 MB.");
      return;
    }
    setInvoiceFile({ uri: file.uri, name: file.name, type: file.mimeType ?? "application/pdf", size: file.size });
  }

  function customFieldValues() {
    const out: { key: string; valueJson: string }[] = [];
    for (const field of fields) {
      const raw = (fieldValues[field.key] ?? "").trim();
      if (!raw) {
        if (field.required) throw new Error(`${field.label} is required.`);
        continue;
      }
      if (field.fieldType === "number") {
        const number = Number(raw);
        if (!Number.isFinite(number)) throw new Error(`${field.label} must be a number.`);
        out.push({ key: field.key, valueJson: String(number) });
      } else if (field.fieldType === "boolean") {
        out.push({ key: field.key, valueJson: raw === "true" ? "true" : "false" });
      } else {
        out.push({ key: field.key, valueJson: JSON.stringify(raw) });
      }
    }
    return out;
  }

  async function save() {
    if (!categoryId) return;
    setError(null);
    let custom: { key: string; valueJson: string }[];
    try {
      custom = fields.length === 0 ? (existing?.categoryId === categoryId ? existing.customFields : []) : customFieldValues();
    } catch (caught) {
      setError(errorMessage(caught));
      return;
    }
    let costMinor: number | null = null;
    if (cost.trim()) {
      costMinor = parseMoneyToMinor(cost);
      if (costMinor == null) return setError("Enter the cost as a number.");
      if (costMinor < 0) return setError("The cost can't be negative.");
    }
    const code = (currency.trim() || defaultCurrency).toUpperCase();
    if (costMinor != null && code.length !== 3) return setError("Currency must be a 3-letter code, like USD.");
    if (!existing && invoiceNumber.trim() && !invoiceFile) return setError("Choose the invoice file, or clear the invoice number.");

    const serials = (existing?.serials ?? []).filter((s) => !s.isPrimary).map((s) => ({ serialRaw: s.serialRaw, isPrimary: false }));
    if (serial.trim()) serials.unshift({ serialRaw: serial.trim(), isPrimary: true });
    else if (serials[0]) serials[0] = { ...serials[0], isPrimary: true };

    const common = {
      assetTag: tag.trim(),
      categoryId: categoryId as Id<"categories">,
      name: name.trim(),
      make: make.trim() || undefined,
      model: model.trim() || undefined,
      condition,
      status: held ? (existing?.status ?? status) : status,
      locationId: ((held ? existing?.locationId : locationId) ?? undefined) as Id<"locations"> | undefined,
      purchaseDate: purchaseDate ? utcMidnight(purchaseDate) : undefined,
      purchaseCostMinor: costMinor ?? undefined,
      purchaseCurrency: costMinor == null ? undefined : code,
      vendor: vendor.trim() || undefined,
      warrantyExpiresAt: warranty ? utcMidnight(warranty) : undefined,
      ownership: ownership === (existing?.ownership ?? "owned") ? undefined : ownership,
      notes: notes.trim() || undefined,
      serials,
      customFields: custom,
      extraFields: extras.filter((row) => row.label.trim()).map((row) => ({ label: row.label.trim(), value: row.value.trim() })),
    };
    setBusy(true);
    try {
      if (existing) {
        await update({ ...common, assetId: existing.id, costCenter: costCenter.trim() || null });
        router.back();
        return;
      }
      const { assetId: id } = await create({
        ...common,
        costCenter: costCenter.trim() || undefined,
        stockItemId: (stockItemId ?? undefined) as Id<"stockItems"> | undefined,
      });
      if (invoiceFile) {
        try {
          await uploadInvoice(convex, invoiceFile, { invoiceNumber: invoiceNumber.trim() || undefined, assetId: id });
        } catch (caught) {
          Alert.alert("The asset was created, but the invoice wasn't saved", `${errorMessage(caught)} Link the invoice from the asset page.`);
        }
      }
      router.back();
      router.push(routes.asset(id));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  // Step 1 for a new asset: which inventory item it comes from.
  if (showInventoryStep) {
    if (creatingStock) {
      return (
        <NewStockStep
          defaultName={stockSearch.trim()}
          categories={allCategories.filter((c) => c.kind === "both" && !c.isArchived)}
          defaultCurrency={defaultCurrency}
          onBack={() => setCreatingStock(false)}
          onCreate={async (input) => {
            const { stockItemId: id } = await createStock(input);
            setCreatingStock(false);
            await pickStockItem(id);
          }}
        />
      );
    }
    return (
      <>
        <SheetHeader title="Choose inventory item" />
        <FormScreen>
          <Section title="Pull from inventory">
            <Field placeholder="Search by SKU, name, or category" onChangeText={setStockSearch} autoCorrect={false} />
            {stock.status === "loading" ? <NavRow title="Loading inventory…" /> : null}
            {stockItems.map((item) => (
              <NavRow
                key={item.id}
                title={item.name}
                subtitle={[item.sku, item.categoryName].filter(Boolean).join(" · ")}
                value={`${Math.round(item.onHand ?? 0)} on hand`}
                onPress={() => void pickStockItem(item.id)}
              />
            ))}
            {stock.status === "ready" && stockItems.length === 0 ? (
              <NavRow
                title={stockSearch.trim() ? `No inventory item matches “${stockSearch.trim()}”.` : "No stocked asset items yet."}
                subtitle={can("inventory.write") ? "Add an “Assets and stock” item to inventory, or create a standalone asset below." : "Only admins and managers can add new inventory items."}
              />
            ) : null}
            {can("inventory.write") ? (
              <ActionRow icon="add" label={stockSearch.trim() ? `Add “${stockSearch.trim()}” to inventory` : "New inventory item"} onPress={() => setCreatingStock(true)} />
            ) : null}
            <SectionFooter>
              <Note>Shows Tagged assets and Assets and stock items. If stock is on hand at the asset's location, 1 unit is pulled automatically.</Note>
            </SectionFooter>
          </Section>
          <Section>
            <NavRow icon="tag" title="Standalone asset" onPress={startStandalone} />
            <SectionFooter>
              <Note>For one-off, fixed, or leased gear that isn't tracked by quantity in inventory.</Note>
            </SectionFooter>
          </Section>
          <ErrorNote message={error} />
        </FormScreen>
      </>
    );
  }

  const missing = [!tag.trim() && "an asset tag", !name.trim() && "a name", !categoryId && "a category"].filter(Boolean) as string[];
  const balance = selectedStock.data && locationId ? selectedStock.data.balances.find((row) => row.locationId === locationId)?.quantity ?? 0 : null;
  const stockHint = selectedStock.data
    ? locationId
      ? balance && balance >= 1
        ? `${Math.round(balance)} on hand here. 1 unit will be pulled from inventory.`
        : "0 on hand here. The asset will link to this item without changing stock."
      : selectedStock.data.balances.reduce((sum, row) => sum + row.quantity, 0) > 0
        ? "Choose a location with stock on hand to pull 1 unit from inventory."
        : "No stock on hand. The asset will link to this item without changing stock."
    : null;
  const categoryName = allCategories.find((c) => c.id === categoryId)?.name ?? "Category";

  return (
    <>
      <SheetHeader title={existing ? "Edit asset" : "New asset"} confirm="Save" busy={busy} disabled={missing.length > 0} onConfirm={() => void save()} />
      <FormScreen key={formKey}>
        {!existing ? (
          <Section title="Inventory item">
            {selectedStock.data ? (
              <NavRow
                title={selectedStock.data.name}
                subtitle={`${selectedStock.data.sku} · ${Math.round(selectedStock.data.balances.reduce((sum, row) => sum + row.quantity, 0))} on hand`}
                value="Change"
                onPress={() => {
                  setStockItemId(null);
                  setStandalone(false);
                }}
              />
            ) : (
              <NavRow title="Standalone asset" value="Pull from inventory" onPress={() => setStandalone(false)} />
            )}
          </Section>
        ) : null}

        <Section title="Identity">
          <Row spacing={8} alignment="center">
            <Field placeholder="Asset tag" defaultValue={tag} onChangeText={setTag} autoCapitalize="characters" autoCorrect={false} />
            <ActionRow icon="scan" label="Scan" onPress={() => void scanInto("tag")} />
          </Row>
          <Field placeholder="Name, e.g. Priya's MacBook Pro" defaultValue={name} onChangeText={setName} />
          <Picker selectedValue={categoryId ?? ""} onValueChange={(value) => setCategoryId(value ? String(value) : null)}>
            <Picker.Item label="Category: choose…" value="" />
            {assetCategories.map((category) => (
              <Picker.Item key={category.id} label={`Category: ${category.name}`} value={category.id} />
            ))}
          </Picker>
          {missing.length > 0 ? (
            <SectionFooter>
              <Note>{`Add ${missing.join(", ")} to save.`}</Note>
            </SectionFooter>
          ) : existing && tag.trim() !== existing.assetTag ? (
            <SectionFooter>
              <Note>{`Labels printed with ${existing.assetTag} will still scan.`}</Note>
            </SectionFooter>
          ) : null}
        </Section>

        {fields.length > 0 ? (
          <Section title={`${categoryName} fields`}>
            {fields.map((field) => {
              const label = field.label + (field.required ? " *" : "");
              const value = fieldValues[field.key] ?? "";
              const set = (next: string) => setFieldValues((current) => ({ ...current, [field.key]: next }));
              if (field.fieldType === "select") {
                return (
                  <Picker key={field.key} selectedValue={value} onValueChange={(next) => set(String(next))}>
                    <Picker.Item label={`${label}: none`} value="" />
                    {field.allowedValues.map((option) => (
                      <Picker.Item key={option} label={`${label}: ${option}`} value={option} />
                    ))}
                  </Picker>
                );
              }
              if (field.fieldType === "boolean") {
                return <Switch key={field.key} label={label} value={value === "true"} onValueChange={(on) => set(on ? "true" : "false")} />;
              }
              if (field.fieldType === "date") {
                const [y, m, d] = value.split("-").map(Number);
                return (
                  <DateRow
                    key={field.key}
                    title={label}
                    value={y && m && d ? new Date(y, m - 1, d) : null}
                    onChange={(date) =>
                      set(date ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}` : "")
                    }
                  />
                );
              }
              return (
                <Field
                  key={field.key}
                  label={label}
                  defaultValue={value}
                  onChangeText={set}
                  keyboardType={field.fieldType === "number" ? "decimal-pad" : "default"}
                />
              );
            })}
          </Section>
        ) : null}

        <Section title="State">
          <Picker selectedValue={status} enabled={!held} onValueChange={(value) => setStatus(value as AssetStatus)}>
            {statusChoices.map((value) => (
              <Picker.Item key={value} label={`Status: ${ASSET_STATUS_LABELS[value]}`} value={value} />
            ))}
          </Picker>
          <Picker selectedValue={condition} onValueChange={(value) => setCondition(value as AssetCondition)}>
            {ASSET_CONDITIONS.map((value) => (
              <Picker.Item key={value} label={`Condition: ${ASSET_CONDITION_LABELS[value]}`} value={value} />
            ))}
          </Picker>
          {held ? null : <LocationPicker value={locationId} onChange={setLocationId} noneLabel="Location: none" />}
          {held ? (
            <SectionFooter>
              <Note>Return the asset to change its status, or move it with a transfer.</Note>
            </SectionFooter>
          ) : stockHint ? (
            <SectionFooter>
              <Note>{stockHint}</Note>
            </SectionFooter>
          ) : null}
        </Section>

        <Section title="Hardware">
          <Field label="Make" defaultValue={make} onChangeText={setMake} />
          <Field label="Model" defaultValue={model} onChangeText={setModel} />
          <Row spacing={8} alignment="center">
            <Field placeholder="Serial number" defaultValue={serial} onChangeText={setSerial} autoCapitalize="characters" autoCorrect={false} />
            <ActionRow icon="scan" label="Scan" onPress={() => void scanInto("serial")} />
          </Row>
        </Section>

        <Section title="Ownership and purchase">
          <Picker selectedValue={ownership} onValueChange={(value) => setOwnership(value as AssetOwnership)}>
            {ASSET_OWNERSHIP.map((value) => (
              <Picker.Item key={value} label={`Ownership: ${ASSET_OWNERSHIP_LABELS[value]}`} value={value} />
            ))}
          </Picker>
          <Field label="Vendor" defaultValue={vendor} onChangeText={setVendor} />
          <Row spacing={8} alignment="center">
            <Field label={ownership === "owned" ? "Cost" : "Buyout value"} placeholder="1299.00" defaultValue={cost} onChangeText={setCost} keyboardType="decimal-pad" />
            <Field placeholder={defaultCurrency} defaultValue={currency} onChangeText={(value) => setCurrency(value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3))} autoCapitalize="characters" maxLength={3} />
          </Row>
          <Field
            label="Cost center"
            placeholder={existing && !existing.costCenter && existing.chargedCostCenter ? `Holder's: ${existing.chargedCostCenter}` : "Holder's cost center"}
            defaultValue={costCenter}
            onChangeText={setCostCenter}
          />
          <DateRow title="Purchase date" value={purchaseDate} onChange={setPurchaseDate} />
          <DateRow title="Warranty ends" value={warranty} onChange={setWarranty} />
          <SectionFooter>
            <Note>
              {ownership === "owned"
                ? "Cost and currency are saved together. Leave the cost blank if you don't have it yet."
                : "Not depreciated. Keep the lease terms on a lease contract on the web."}
            </Note>
          </SectionFooter>
        </Section>

        <Section title="Custom fields">
          {extras.map((row, index) => (
            <Row key={index} spacing={8} alignment="center">
              <Field
                placeholder="Name"
                defaultValue={row.label}
                onChangeText={(label) => setExtras((rows) => rows.map((r, i) => (i === index ? { ...r, label } : r)))}
              />
              <Field
                placeholder="Value"
                defaultValue={row.value}
                onChangeText={(value) => setExtras((rows) => rows.map((r, i) => (i === index ? { ...r, value } : r)))}
              />
              <ActionRow
                icon="remove"
                label=""
                destructive
                onPress={() => {
                  setExtras((rows) => rows.filter((_, i) => i !== index));
                  setFormKey((key) => key + 1);
                }}
              />
            </Row>
          ))}
          {extras.length < 20 ? <ActionRow icon="add" label="Add custom field" onPress={() => setExtras((rows) => [...rows, { label: "", value: "" }])} /> : null}
          <SectionFooter>
            <Note>Anything else worth noting on this record. Searchable.</Note>
          </SectionFooter>
        </Section>

        {!existing && has("invoices") ? (
          <Section title="Invoice">
            {invoiceFile ? <NavRow icon="document" title={invoiceFile.name} value="Remove" onPress={() => setInvoiceFile(null)} /> : null}
            <ActionRow icon="upload" label={invoiceFile ? "Choose another file…" : "Attach invoice…"} onPress={() => void pickInvoice()} />
            <Field label="Invoice number" placeholder="INV-1042" defaultValue={invoiceNumber} onChangeText={setInvoiceNumber} autoCorrect={false} />
            <SectionFooter>
              <Note>Optional. PDF, JPEG, PNG or WebP, up to 25 MB. The same file or number is stored once.</Note>
            </SectionFooter>
          </Section>
        ) : null}

        <Section title="Notes">
          <Field placeholder="Anything worth knowing about this asset" defaultValue={notes} onChangeText={setNotes} multiline numberOfLines={4} />
        </Section>
        <ErrorNote message={error} />
        {busy ? (
          <Section>
            <Text textStyle={{ color: theme.secondaryText }}>Saving…</Text>
          </Section>
        ) : null}
      </FormScreen>
    </>
  );
}

/** A new "Assets and stock" inventory item, created before the asset that pulls from it. */
function NewStockStep({
  defaultName,
  categories,
  defaultCurrency,
  onBack,
  onCreate,
}: {
  defaultName: string;
  categories: { id: string; name: string }[];
  defaultCurrency: string;
  onBack: () => void;
  onCreate: (input: {
    sku: string;
    name: string;
    unit?: string;
    categoryId?: Id<"categories">;
    reorderPoint?: number;
    unitCostMinor?: number;
    unitCurrency?: string;
  }) => Promise<void>;
}) {
  const [sku, setSku] = useState("");
  const [name, setName] = useState(defaultName);
  const [categoryId, setCategoryId] = useState("");
  const [unit, setUnit] = useState("each");
  const [reorder, setReorder] = useState("");
  const [cost, setCost] = useState("");
  const [currency, setCurrency] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    let reorderPoint: number | undefined;
    if (reorder.trim()) {
      const value = Number(reorder);
      if (!Number.isInteger(value) || value < 0) return setError("Reorder point must be a whole number.");
      reorderPoint = value;
    }
    let unitCostMinor: number | undefined;
    if (cost.trim()) {
      const value = parseMoneyToMinor(cost);
      if (value == null) return setError("Enter the unit cost as a number.");
      if (value < 0) return setError("Unit cost can't be negative.");
      unitCostMinor = value;
    }
    const code = (currency.trim() || defaultCurrency).toUpperCase();
    if (unitCostMinor != null && code.length !== 3) return setError("Currency must be a 3-letter code, like USD.");
    setBusy(true);
    try {
      await onCreate({
        sku: sku.trim(),
        name: name.trim(),
        unit: unit.trim() || undefined,
        categoryId: (categoryId || undefined) as Id<"categories"> | undefined,
        reorderPoint,
        unitCostMinor,
        unitCurrency: unitCostMinor == null ? undefined : code,
      });
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SheetHeader title="New inventory item" cancelLabel="Back" confirm="Continue" busy={busy} disabled={!sku.trim() || !name.trim()} onConfirm={() => void submit()} />
      <FormScreen>
        <Section title="Inventory item">
          <Field label="SKU" placeholder="MBP-14-M4" onChangeText={setSku} autoCapitalize="characters" autoCorrect={false} />
          <Field label="Name" placeholder="MacBook Pro 14" defaultValue={defaultName} onChangeText={setName} />
          <Picker selectedValue={categoryId} onValueChange={(value) => setCategoryId(String(value))}>
            <Picker.Item label="Category: none" value="" />
            {categories.map((category) => (
              <Picker.Item key={category.id} label={`Category: ${category.name}`} value={category.id} />
            ))}
          </Picker>
          <SectionFooter>
            <Note>Uses an “Assets and stock” category so it appears here and pre-fills the asset category.</Note>
          </SectionFooter>
        </Section>
        <Section title="Stock details">
          <Field label="Unit" placeholder="each" defaultValue="each" onChangeText={setUnit} />
          <Field label="Reorder at" placeholder="Optional" onChangeText={setReorder} keyboardType="number-pad" />
          <Row spacing={8} alignment="center">
            <Field label="Unit cost" placeholder="1299.00" onChangeText={setCost} keyboardType="decimal-pad" />
            <Field placeholder={defaultCurrency} onChangeText={(value) => setCurrency(value.toUpperCase())} autoCapitalize="characters" maxLength={3} />
          </Row>
        </Section>
        <ErrorNote message={error} />
        <Section>
          <ActionRow label="Back to inventory list" icon="chevronLeft" onPress={onBack} />
        </Section>
      </FormScreen>
    </>
  );
}

/** A stored custom-field JSON value as the text the form edits. */
function plain(json: string) {
  try {
    const value: unknown = JSON.parse(json);
    if (typeof value === "string") return value;
    if (typeof value === "boolean") return value ? "true" : "false";
    if (typeof value === "number") return String(value);
  } catch {
    // Not JSON.
  }
  return "";
}
