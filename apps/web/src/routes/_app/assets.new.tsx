import { api } from "@itam/convex/api";
import {
  ASSET_CONDITIONS,
  ASSET_CONDITION_LABELS,
  ASSET_STATUSES,
  ASSET_STATUS_LABELS,
  cleanExtraFields,
  readConvexError,
  validateMoney,
  type AssetOwnership,
  type ExtraField,
} from "@itam/shared";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { ArrowLeft, ChevronRight, Package, PackagePlus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { invoiceFileError, invoiceFileType, invoiceSaveMessage, postInvoiceFile, prepareInvoiceFile, INVOICE_ACCEPT } from "~/lib/invoice-file";
import { BlockSkeleton } from "~/components/loading";
import { buildCustomFields, CustomFieldControl, minorUnits, shownValue, utcDateMs } from "~/components/category-fields";
import { ExtraFieldsEditor } from "~/components/extra-fields-editor";
import { costLabel, OwnershipField } from "~/components/asset-edit-form";
import { MoneyFields, moneyDraft, readMoney } from "~/components/money-fields";
import { track } from "~/lib/analytics";
import { OptionSelect } from "~/components/option-select";
import { CategoryPicker, LocationPicker } from "~/components/catalog-pickers";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { FilePicker } from "~/components/file-picker";
import { Input } from "~/components/ui/input";
import { Skeleton } from "~/components/ui/skeleton";
import { Textarea } from "~/components/ui/textarea";
import { PageHeader, SearchInput } from "~/components/page-kit";

export const Route = createFileRoute("/_app/assets/new")({
  head: () => ({ meta: [{ title: "New asset · Nidus" }] }),
  component: NewAssetPage,
});

const editableStatuses = ASSET_STATUSES.filter((status) => status !== "assigned");

function NewAssetPage() {
  const navigate = useNavigate();
  const access = useQuery(api.authz.getMyAccess, {});
  const categories = useQuery(api.categories.list, {});
  const locations = useQuery(api.locations.list, {});
  const stockList = useQuery(api.stock.list, {});
  const create = useMutation(api.assets.create);
  const generateUploadUrl = useMutation(api.invoices.generateUploadUrl);
  const saveInvoice = useMutation(api.invoices.save);

  // Step 1: pick an inventory item or create one inline before filling the asset details.
  const [selectedStockItemId, setSelectedStockItemId] = useState<string | null>(null);
  const [creatingStock, setCreatingStock] = useState(false);
  const [stockSearch, setStockSearch] = useState("");
  const prefilledForId = useRef<string | null>(null);
  const tagPrefilledForId = useRef<string | null>(null);

  const [assetTag, setAssetTag] = useState("");
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [serial, setSerial] = useState("");
  const [condition, setCondition] = useState<(typeof ASSET_CONDITIONS)[number]>("good");
  const [status, setStatus] = useState<(typeof editableStatuses)[number]>("in_stock");
  const [ownership, setOwnership] = useState<AssetOwnership>("owned");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [purchaseCost, setPurchaseCost] = useState("");
  const [purchaseCurrency, setPurchaseCurrency] = useState("");
  const [vendor, setVendor] = useState("");
  const [costCenter, setCostCenter] = useState("");
  const [warranty, setWarranty] = useState("");
  const [notes, setNotes] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState<ExtraField[]>([]);
  const [pending, setPending] = useState(false);

  const stockDetail = useQuery(
    api.stock.get,
    selectedStockItemId ? { stockItemId: selectedStockItemId as never } : "skip",
  );
  const suggestedTags = useQuery(
    api.stock.suggestAssetTags,
    selectedStockItemId ? { stockItemId: selectedStockItemId as never, count: 1 } : "skip",
  );
  const category = useQuery(api.categories.get, categoryId ? { categoryId: categoryId as never } : "skip");

  const assetCategories = useMemo(
    () => (categories?.categories ?? []).filter((item) => !item.isArchived && item.kind !== "stock"),
    [categories],
  );
  const stockCategories = useMemo(
    () => (categories?.categories ?? []).filter((item) => !item.isArchived && item.kind !== "asset"),
    [categories],
  );

  // Pre-fill asset fields once per selected inventory item.
  useEffect(() => {
    if (!selectedStockItemId || !stockDetail || prefilledForId.current === selectedStockItemId) return;
    prefilledForId.current = selectedStockItemId;
    setName(stockDetail.name);
    const matchingAssetCategory =
      stockDetail.categoryId && assetCategories.some((cat) => cat.id === stockDetail.categoryId)
        ? stockDetail.categoryId
        : "";
    setCategoryId(matchingAssetCategory);
    setCustom({});
    setCondition((stockDetail.condition as (typeof ASSET_CONDITIONS)[number] | null) ?? "good");
    if (stockDetail.unitCostMinor !== null && stockDetail.unitCurrency) {
      setPurchaseCost((stockDetail.unitCostMinor / 100).toFixed(2));
      setPurchaseCurrency(stockDetail.unitCurrency);
    } else {
      setPurchaseCost("");
      setPurchaseCurrency("");
    }
    const stockedLocation = stockDetail.balances.find((balance) => balance.quantity > 0);
    setLocationId(stockedLocation ? stockedLocation.locationId : "");
  }, [selectedStockItemId, stockDetail, assetCategories]);

  // Pre-fill the suggested asset tag once per selected inventory item if the user hasn't typed one yet.
  useEffect(() => {
    if (!selectedStockItemId || !suggestedTags || tagPrefilledForId.current === selectedStockItemId) return;
    tagPrefilledForId.current = selectedStockItemId;
    if (suggestedTags[0] && !assetTag.trim()) {
      setAssetTag(suggestedTags[0]);
    }
  }, [selectedStockItemId, suggestedTags, assetTag]);

  function selectStockItem(id: string) {
    prefilledForId.current = null;
    tagPrefilledForId.current = null;
    setAssetTag("");
    setCreatingStock(false);
    setSelectedStockItemId(id);
  }

  function changeStockItem() {
    prefilledForId.current = null;
    tagPrefilledForId.current = null;
    setSelectedStockItemId(null);
    setCreatingStock(false);
  }

  if (access === undefined || categories === undefined || locations === undefined || stockList === undefined) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (!access.permissions.includes("assets.write")) {
    return (
      <Alert>
        <AlertTitle>You cannot create assets</AlertTitle>
        <AlertDescription>Creating an asset requires permission to write the catalog.</AlertDescription>
      </Alert>
    );
  }

  const canWriteInventory = access.permissions.includes("inventory.write");

  // Step 1: Pick from inventory, or create the inventory item first.
  if (!selectedStockItemId) {
    const term = stockSearch.trim().toLowerCase();
    const filteredItems = stockList.items.filter((item) => {
      if (!term) return true;
      return (
        item.name.toLowerCase().includes(term) ||
        item.sku.toLowerCase().includes(term) ||
        (item.categoryName ?? "").toLowerCase().includes(term)
      );
    });

    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
        <PageHeader
          eyebrow={
            <Link to="/assets" className="hover:text-foreground hover:underline">
              Assets
            </Link>
          }
          title="New asset"
          description="Pull from inventory first. If the item is not in inventory yet, add it here and then finish the asset."
          actions={
            canWriteInventory && !creatingStock ? (
              <Button type="button" onClick={() => setCreatingStock(true)}>
                <PackagePlus />
                New inventory item
              </Button>
            ) : null
          }
        />

        {creatingStock ? (
          <section className="grid gap-4 border-t pt-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
            <div className="flex flex-col gap-1">
              <h2 className="font-medium">Add to inventory</h2>
              <p className="text-sm text-muted-foreground">
                Create the inventory item first. You will finish the asset details on the next step.
              </p>
            </div>
            <div className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4">
              <InlineCreateStockForm
                initialName={stockSearch.trim()}
                defaultReorderPoint={stockList.defaultReorderPoint}
                categories={stockCategories}
                onCancel={() => setCreatingStock(false)}
                onCreated={(stockItemId) => selectStockItem(stockItemId)}
              />
            </div>
          </section>
        ) : (
          <section className="grid gap-4 border-t pt-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
            <div className="flex flex-col gap-1">
              <h2 className="font-medium">Step 1 · Inventory item</h2>
              <p className="text-sm text-muted-foreground">
                Choose the item this asset comes from. If stock is on hand at the asset&apos;s location, 1 unit will be pulled automatically.
              </p>
            </div>
            <div className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4">
              <SearchInput
                value={stockSearch}
                onChange={setStockSearch}
                placeholder="Search inventory by SKU, name, or category…"
              />

              {filteredItems.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-md border border-dashed py-10 text-center">
                  <Package className="size-8 text-muted-foreground" />
                  <div className="flex flex-col gap-1">
                    <p className="font-medium">
                      {stockList.items.length === 0
                        ? "No inventory items yet"
                        : `No inventory item matching "${stockSearch.trim()}"`}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {canWriteInventory
                        ? "Add it to inventory first, then continue creating the asset."
                        : "Only admins and managers can add new inventory items. Ask an admin to add it, or choose another item."}
                    </p>
                  </div>
                  {canWriteInventory ? (
                    <Button type="button" onClick={() => setCreatingStock(true)}>
                      <PackagePlus />
                      {stockSearch.trim() ? `Add "${stockSearch.trim()}" to inventory` : "New inventory item"}
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="divide-y rounded-md border">
                  {filteredItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectStockItem(item.id)}
                      className="flex w-full items-center justify-between gap-4 px-3.5 py-3 text-left transition-colors hover:bg-muted/50"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-medium">{item.name}</span>
                          <span className="font-mono text-xs text-muted-foreground">{item.sku}</span>
                        </div>
                        {item.categoryName ? (
                          <p className="text-xs text-muted-foreground">{item.categoryName}</p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge variant={item.onHand > 0 ? "secondary" : "outline"}>
                          {item.onHand > 0 ? `${item.onHand} on hand` : "0 on hand"}
                        </Badge>
                        <ChevronRight className="size-4 text-muted-foreground" />
                      </div>
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Button type="button" variant="outline" asChild>
                  <Link to="/assets">Cancel</Link>
                </Button>
                {canWriteInventory && filteredItems.length > 0 ? (
                  <Button type="button" variant="ghost" onClick={() => setCreatingStock(true)}>
                    <PackagePlus />
                    Not listed? Add to inventory
                  </Button>
                ) : null}
              </div>
            </div>
          </section>
        )}
      </div>
    );
  }

  // Step 2: Finish creating the asset, linked to the selected inventory item.
  const fields = (category?.fields ?? []).filter((field) => !field.isArchived);
  const selectedSummary = stockList.items.find((item) => item.id === selectedStockItemId);
  const totalOnHand = stockDetail
    ? stockDetail.balances.reduce((sum, balance) => sum + balance.quantity, 0)
    : (selectedSummary?.onHand ?? 0);
  const onHandAtLocation = locationId && stockDetail
    ? (stockDetail.balances.find((balance) => balance.locationId === locationId)?.quantity ?? 0)
    : 0;
  const locationHint = locationId
    ? onHandAtLocation >= 1
      ? `${onHandAtLocation} on hand here. 1 unit will be pulled from inventory.`
      : "0 on hand here. The asset will link to this item without changing stock."
    : totalOnHand > 0
      ? "Choose a location with stock on hand to pull 1 unit from inventory."
      : "No stock on hand. The asset will link to this item without changing stock.";

  return (
    <form
      className="mx-auto flex w-full max-w-5xl flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!categoryId) {
          toast.error("Choose a category first.");
          return;
        }
        const purchased = utcDateMs(purchaseDate);
        const warrantyExpiresAt = utcDateMs(warranty);
        if (purchaseDate && purchased === undefined) {
          toast.error("Purchase date must be a real date.");
          return;
        }
        if (warranty && warrantyExpiresAt === undefined) {
          toast.error("Warranty date must be a real date.");
          return;
        }
        const cost = minorUnits(purchaseCost);
        if (purchaseCost.trim() && cost === undefined) {
          toast.error("Purchase cost must be a positive amount with up to two decimal places.");
          return;
        }
        const moneyError = validateMoney(cost, purchaseCurrency);
        if (moneyError) {
          toast.error(moneyError);
          return;
        }
        const built = buildCustomFields(fields, custom);
        if (!built.ok) {
          toast.error(built.error);
          return;
        }
        const extraFields = cleanExtraFields(extra);
        if (!extraFields.ok) {
          toast.error(extraFields.error);
          return;
        }
        if (invoiceNumber.trim() && !invoiceFile) {
          toast.error("Choose the invoice file, or clear the invoice number.");
          return;
        }
        if (invoiceFile) {
          const problem = invoiceFileError(invoiceFile);
          if (problem) {
            toast.error(problem);
            return;
          }
        }
        setPending(true);
        void create({
          assetTag,
          name,
          categoryId: categoryId as never,
          condition,
          status,
          stockItemId: selectedStockItemId as never,
          ...(ownership !== "owned" ? { ownership } : {}),
          serials: serial.trim() ? [{ serialRaw: serial.trim(), isPrimary: true }] : [],
          customFields: built.values,
          ...(extraFields.values.length > 0 ? { extraFields: extraFields.values } : {}),
          ...(locationId ? { locationId: locationId as never } : {}),
          ...(make.trim() ? { make: make.trim() } : {}),
          ...(model.trim() ? { model: model.trim() } : {}),
          ...(vendor.trim() ? { vendor: vendor.trim() } : {}),
          ...(costCenter.trim() ? { costCenter: costCenter.trim() } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          ...(purchased !== undefined ? { purchaseDate: purchased } : {}),
          ...(warrantyExpiresAt !== undefined ? { warrantyExpiresAt } : {}),
          ...(cost !== undefined
            ? { purchaseCostMinor: cost, purchaseCurrency: purchaseCurrency.trim().toUpperCase() }
            : {}),
        })
          .then(async (result) => {
            track("asset_created");
            const createdMessage = result.stockDeducted
              ? "Asset created (1 pulled from inventory)"
              : "Asset created";
            const contentType = invoiceFile ? invoiceFileType(invoiceFile) : null;
            if (invoiceFile && contentType) {
              try {
                const { uploadUrl } = await generateUploadUrl({});
                const ready = await prepareInvoiceFile(invoiceFile);
                const storageId = await postInvoiceFile(ready, uploadUrl);
                const saved = await saveInvoice({
                  storageId,
                  fileName: ready.name,
                  contentType: invoiceFileType(ready) ?? contentType,
                  assetId: result.assetId,
                  ...(invoiceNumber.trim() ? { invoiceNumber: invoiceNumber.trim() } : {}),
                });
                if (!saved.ok) {
                  toast.error(saved.message);
                  toast.success(`${createdMessage}. Link the invoice from the asset page.`);
                } else {
                  toast.success(`${createdMessage}. ${invoiceSaveMessage(saved)}`);
                }
              } catch (error) {
                toast.error(readConvexError(error, "The asset was created, but the invoice upload failed."));
              }
            } else {
              toast.success(createdMessage);
            }
            void navigate({ to: "/assets/$assetId", params: { assetId: result.assetId } });
          })
          .catch((error: unknown) => toast.error(readConvexError(error, "Could not create the asset.")))
          .finally(() => setPending(false));
      }}
    >
      <PageHeader
        eyebrow={
          <Link to="/assets" className="hover:text-foreground hover:underline">
            Assets
          </Link>
        }
        title="New asset"
        description={<>Fill in the catalog record for this company. A serial is optional unless the company requires one. Custom fields come from the category you choose.</>}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <Package className="size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Inventory item</span>
              <span className="font-mono text-xs text-muted-foreground">
                {stockDetail?.sku ?? selectedSummary?.sku ?? ""}
              </span>
            </div>
            <p className="truncate font-medium">
              {stockDetail?.name ?? selectedSummary?.name ?? "Loading…"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={totalOnHand > 0 ? "secondary" : "outline"}>
            {totalOnHand > 0 ? `${totalOnHand} on hand` : "0 on hand"}
          </Badge>
          <Button type="button" variant="outline" size="sm" onClick={changeStockItem}>
            <ArrowLeft />
            Change
          </Button>
        </div>
      </div>

      <section className="grid gap-4 border-t pt-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-1">
          <h2 className="font-medium">Identity</h2>
          <p className="text-sm text-muted-foreground">The tag is what a label and a scan look up. The name is what people read.</p>
        </div>
        <div className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4">
          <FieldGroup className="grid gap-3 md:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="new-tag">Asset tag</FieldLabel>
              <Input
                id="new-tag"
                value={assetTag}
                onChange={(event) => setAssetTag(event.target.value)}
                required
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                enterKeyHint="next"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-name">Name</FieldLabel>
              <Input
                id="new-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                autoComplete="off"
                enterKeyHint="next"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-category">Category</FieldLabel>
              <CategoryPicker
                id="new-category"
                kind="asset"
                value={categoryId}
                onValueChange={(value) => {
                  setCategoryId(value);
                  setCustom({});
                }}
                categories={assetCategories}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-location">Location</FieldLabel>
              <LocationPicker
                id="new-location"
                value={locationId}
                onValueChange={setLocationId}
                placeholder="None"
                noneLabel="None"
                locations={locations.locations.filter((location) => !location.isArchived)}
              />
              <FieldDescription>{locationHint}</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="new-make">Make</FieldLabel>
              <Input id="new-make" value={make} onChange={(event) => setMake(event.target.value)} autoComplete="off" />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-model">Model</FieldLabel>
              <Input id="new-model" value={model} onChange={(event) => setModel(event.target.value)} autoComplete="off" />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-serial">Serial</FieldLabel>
              <Input
                id="new-serial"
                value={serial}
                onChange={(event) => setSerial(event.target.value)}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-condition">Condition</FieldLabel>
              <OptionSelect
                id="new-condition"
                value={condition}
                onValueChange={(value) => setCondition(value as typeof condition)}
                options={ASSET_CONDITIONS.map((value) => ({ value, label: ASSET_CONDITION_LABELS[value] }))}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-status">Status</FieldLabel>
              <OptionSelect
                id="new-status"
                value={status}
                onValueChange={(value) => setStatus(value as typeof status)}
                options={editableStatuses.map((value) => ({ value, label: ASSET_STATUS_LABELS[value] }))}
              />
            </Field>
          </FieldGroup>
        </div>
      </section>

      <section className="grid gap-4 border-t pt-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-1">
          <h2 className="font-medium">Ownership and purchase</h2>
          <p className="text-sm text-muted-foreground">Cost and currency are saved together. Leave both blank if you do not have them yet.</p>
        </div>
        <div className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4">
          <FieldGroup className="grid gap-3 md:grid-cols-2">
            <OwnershipField id="new-ownership" value={ownership} onValueChange={setOwnership} />
            <Field>
              <FieldLabel htmlFor="new-purchased">Purchase date</FieldLabel>
              <Input id="new-purchased" type="date" value={purchaseDate} onChange={(event) => setPurchaseDate(event.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-warranty">Warranty ends</FieldLabel>
              <Input id="new-warranty" type="date" value={warranty} onChange={(event) => setWarranty(event.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-cost">{costLabel(ownership)}</FieldLabel>
              <Input
                id="new-cost"
                inputMode="decimal"
                value={purchaseCost}
                onChange={(event) => setPurchaseCost(event.target.value)}
                placeholder="1299.00"
                autoComplete="off"
              />
              <FieldDescription>Amount in the currency, with up to two decimal places.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="new-currency">Currency</FieldLabel>
              <Input
                id="new-currency"
                value={purchaseCurrency}
                onChange={(event) => setPurchaseCurrency(event.target.value.toUpperCase())}
                placeholder="USD"
                maxLength={3}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-vendor">Vendor</FieldLabel>
              <Input id="new-vendor" value={vendor} onChange={(event) => setVendor(event.target.value)} autoComplete="organization" />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-cost-center">Cost center</FieldLabel>
              <Input
                id="new-cost-center"
                value={costCenter}
                maxLength={64}
                autoComplete="off"
                placeholder="Holder's cost center"
                onChange={(event) => setCostCenter(event.target.value)}
              />
            </Field>
          </FieldGroup>
        </div>
      </section>

      {categoryId && category === undefined ? (
        <BlockSkeleton lines={2} label="Loading category fields…" />
      ) : null}
      {fields.length > 0 ? (
        <section className="grid gap-4 border-t pt-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
          <div className="flex flex-col gap-1">
            <h2 className="font-medium">Category fields</h2>
            <p className="text-sm text-muted-foreground">These belong to {category?.name ?? "the category"}.</p>
          </div>
          <div className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4">
            <FieldGroup className="grid gap-3 md:grid-cols-2">
              {fields.map((field) => (
                <CustomFieldControl
                  key={field.key}
                  field={field}
                  value={shownValue(field, custom)}
                  onChange={(value) => setCustom((current) => ({ ...current, [field.key]: value }))}
                />
              ))}
            </FieldGroup>
          </div>
        </section>
      ) : null}

      <section className="grid gap-4 border-t pt-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-1">
          <h2 className="font-medium">Custom fields</h2>
          <p className="text-sm text-muted-foreground">
            Anything else worth keeping on this asset, such as the exact desk or drawer it lives in.
          </p>
        </div>
        <div className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4">
          <ExtraFieldsEditor idPrefix="new-extra" value={extra} onChange={setExtra} />
        </div>
      </section>

      <section className="grid gap-4 border-t pt-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-1">
          <h2 className="font-medium">Invoice</h2>
          <p className="text-sm text-muted-foreground">
            Optional. The same file or invoice number is stored once and can also be linked to other assets and stock.
          </p>
        </div>
        <div className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4">
          <FieldGroup className="grid gap-3 md:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="new-invoice-file">Invoice file</FieldLabel>
              <FilePicker
                id="new-invoice-file"
                accept={INVOICE_ACCEPT}
                buttonLabel="Choose invoice file"
                hint="PDF, JPEG, PNG, or WebP, up to 25 MB."
                fileName={invoiceFile?.name ?? null}
                onFile={setInvoiceFile}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-invoice-number">Invoice number</FieldLabel>
              <Input
                id="new-invoice-number"
                value={invoiceNumber}
                onChange={(event) => setInvoiceNumber(event.target.value)}
                placeholder="INV-1042"
                autoComplete="off"
              />
            </Field>
          </FieldGroup>
        </div>
      </section>

      <section className="grid gap-4 border-t pt-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-1">
          <h2 className="font-medium">Notes</h2>
        </div>
        <div className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4">
          <Field>
            <FieldLabel htmlFor="new-notes">Notes</FieldLabel>
            <Textarea id="new-notes" value={notes} onChange={(event) => setNotes(event.target.value)} />
          </Field>
        </div>
      </section>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Create asset"}
        </Button>
        <Button type="button" variant="outline" asChild>
          <Link to="/assets">Cancel</Link>
        </Button>
      </div>
    </form>
  );
}

function InlineCreateStockForm({
  initialName,
  defaultReorderPoint,
  categories,
  onCancel,
  onCreated,
}: {
  initialName: string;
  defaultReorderPoint: number | null;
  categories: Array<{ id: string; name: string; kind?: string }>;
  onCancel: () => void;
  onCreated: (stockItemId: string) => void;
}) {
  const create = useMutation(api.stock.create);
  const [sku, setSku] = useState("");
  const [name, setName] = useState(initialName);
  const [categoryId, setCategoryId] = useState("");
  const [unit, setUnit] = useState("each");
  const [reorderPoint, setReorderPoint] = useState("");
  const [unitCost, setUnitCost] = useState(() => moneyDraft(null, null));
  const [busy, setBusy] = useState(false);

  const reorderTrimmed = reorderPoint.trim();
  const reorderInvalid = reorderTrimmed !== "" && !/^\d+$/.test(reorderTrimmed);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (reorderInvalid) return;
        const cost = readMoney(unitCost, "Unit cost");
        if (!cost.ok) {
          toast.error(cost.error);
          return;
        }
        setBusy(true);
        void create({
          sku,
          name,
          ...(unit.trim() ? { unit: unit.trim() } : {}),
          ...(categoryId ? { categoryId: categoryId as never } : {}),
          ...(reorderTrimmed ? { reorderPoint: Number(reorderTrimmed) } : {}),
          ...(cost.value ? { unitCostMinor: cost.value.minor, unitCurrency: cost.value.currency } : {}),
        })
          .then((result) => {
            toast.success("Inventory item created");
            onCreated(result.stockItemId);
          })
          .catch((error: unknown) => toast.error(readConvexError(error, "Could not create the inventory item.")))
          .finally(() => setBusy(false));
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
        <Field>
          <FieldLabel htmlFor="inline-stock-sku">SKU</FieldLabel>
          <Input
            id="inline-stock-sku"
            value={sku}
            onChange={(event) => setSku(event.target.value)}
            placeholder="MBP-14-M4"
            required
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="inline-stock-name">Name</FieldLabel>
          <Input
            id="inline-stock-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="MacBook Pro 14"
            required
            autoComplete="off"
          />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="inline-stock-category">Category</FieldLabel>
        <CategoryPicker
          id="inline-stock-category"
          kind="stock"
          value={categoryId}
          onValueChange={setCategoryId}
          placeholder="None"
          noneLabel="None"
          categories={categories}
        />
        <FieldDescription>
          An &ldquo;Assets and stock&rdquo; category will pre-fill the asset category too.
        </FieldDescription>
      </Field>
      <div className="grid gap-4 sm:grid-cols-[10rem_10rem]">
        <Field>
          <FieldLabel htmlFor="inline-stock-unit">Unit</FieldLabel>
          <Input id="inline-stock-unit" value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="each" />
        </Field>
        <Field>
          <FieldLabel htmlFor="inline-stock-reorder">Reorder at</FieldLabel>
          <Input
            id="inline-stock-reorder"
            inputMode="numeric"
            value={reorderPoint}
            aria-invalid={reorderInvalid || undefined}
            onChange={(event) => setReorderPoint(event.target.value)}
            placeholder={defaultReorderPoint === null ? "Default" : `Default (${defaultReorderPoint})`}
          />
        </Field>
      </div>
      <div className="sm:max-w-[20.75rem]">
        <MoneyFields id="inline-stock-cost" label="Unit cost (optional)" value={unitCost} onChange={setUnitCost} placeholder="1299.00" />
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        <Button type="submit" disabled={busy || reorderInvalid}>
          {busy ? "Creating…" : "Create and continue"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Back to inventory
        </Button>
      </div>
    </form>
  );
}
