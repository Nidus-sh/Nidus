import { api } from "@itam/convex/api";
import {
  ASSET_CONDITIONS,
  ASSET_CONDITION_LABELS,
  ASSET_STATUSES,
  ASSET_STATUS_LABELS,
  readConvexError,
  validateCustomFields,
  validateMoney,
  type FieldSpec,
  type FieldType,
} from "@itam/shared";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { invoiceFileError, invoiceFileType, invoiceSaveMessage, postInvoiceFile, INVOICE_ACCEPT } from "~/lib/invoice-file";
import { BlockSkeleton } from "~/components/loading";
import { CheckField } from "~/components/check-field";
import { track } from "~/lib/analytics";
import { OptionSelect } from "~/components/option-select";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { FilePicker } from "~/components/file-picker";
import { Input } from "~/components/ui/input";
import { Skeleton } from "~/components/ui/skeleton";
import { Textarea } from "~/components/ui/textarea";
import { PageHeader } from "~/components/page-kit";

export const Route = createFileRoute("/_app/assets/new")({
  head: () => ({ meta: [{ title: "New asset · Nidus" }] }),
  component: NewAssetPage,
});

const editableStatuses = ASSET_STATUSES.filter((status) => status !== "assigned");

type CategoryField = {
  key: string;
  label: string;
  fieldType: FieldType;
  required: boolean;
  allowedValues: string[];
  defaultJson: string | null;
  isArchived: boolean;
};

function NewAssetPage() {
  const navigate = useNavigate();
  const access = useQuery(api.authz.getMyAccess, {});
  const categories = useQuery(api.categories.list, {});
  const locations = useQuery(api.locations.list, {});
  const create = useMutation(api.assets.create);
  const generateUploadUrl = useMutation(api.invoices.generateUploadUrl);
  const saveInvoice = useMutation(api.invoices.save);
  const [assetTag, setAssetTag] = useState("");
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [serial, setSerial] = useState("");
  const [condition, setCondition] = useState<(typeof ASSET_CONDITIONS)[number]>("good");
  const [status, setStatus] = useState<(typeof editableStatuses)[number]>("in_stock");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [purchaseCost, setPurchaseCost] = useState("");
  const [purchaseCurrency, setPurchaseCurrency] = useState("");
  const [vendor, setVendor] = useState("");
  const [warranty, setWarranty] = useState("");
  const [notes, setNotes] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const category = useQuery(api.categories.get, categoryId ? { categoryId: categoryId as never } : "skip");

  if (access === undefined || categories === undefined || locations === undefined) {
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

  const assetCategories = categories.categories.filter(
    (item) => !item.isArchived && item.kind !== "stock",
  );
  const fields = (category?.fields ?? []).filter((field) => !field.isArchived);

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
          serials: serial.trim() ? [{ serialRaw: serial.trim(), isPrimary: true }] : [],
          customFields: built.values,
          ...(locationId ? { locationId: locationId as never } : {}),
          ...(make.trim() ? { make: make.trim() } : {}),
          ...(model.trim() ? { model: model.trim() } : {}),
          ...(vendor.trim() ? { vendor: vendor.trim() } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          ...(purchased !== undefined ? { purchaseDate: purchased } : {}),
          ...(warrantyExpiresAt !== undefined ? { warrantyExpiresAt } : {}),
          ...(cost !== undefined
            ? { purchaseCostMinor: cost, purchaseCurrency: purchaseCurrency.trim().toUpperCase() }
            : {}),
        })
          .then(async (result) => {
            track("asset_created");
            const contentType = invoiceFile ? invoiceFileType(invoiceFile) : null;
            if (invoiceFile && contentType) {
              try {
                const { uploadUrl } = await generateUploadUrl({});
                const storageId = await postInvoiceFile(invoiceFile, uploadUrl);
                const saved = await saveInvoice({
                  storageId,
                  fileName: invoiceFile.name,
                  contentType,
                  assetId: result.assetId,
                  ...(invoiceNumber.trim() ? { invoiceNumber: invoiceNumber.trim() } : {}),
                });
                if (!saved.ok) {
                  toast.error(saved.message);
                  toast.success("Asset created. Link the invoice from the asset page.");
                } else {
                  toast.success(`Asset created. ${invoiceSaveMessage(saved)}`);
                }
              } catch (error) {
                toast.error(readConvexError(error, "The asset was created, but the invoice upload failed."));
              }
            } else {
              toast.success("Asset created");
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
              <OptionSelect
                id="new-category"
                value={categoryId}
                onValueChange={(value) => {
                  setCategoryId(value);
                  setCustom({});
                }}
                options={assetCategories.map((item) => ({ value: item.id, label: item.name }))}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-location">Location</FieldLabel>
              <OptionSelect
                id="new-location"
                value={locationId}
                onValueChange={setLocationId}
                placeholder="None"
                options={[
                  { value: "", label: "None" },
                  ...locations.locations.map((location) => ({ value: location.id, label: location.name })),
                ]}
              />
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
          <h2 className="font-medium">Purchase</h2>
          <p className="text-sm text-muted-foreground">Cost and currency are saved together. Leave both blank if you do not have them yet.</p>
        </div>
        <div className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4">
          <FieldGroup className="grid gap-3 md:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="new-purchased">Purchase date</FieldLabel>
              <Input id="new-purchased" type="date" value={purchaseDate} onChange={(event) => setPurchaseDate(event.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-warranty">Warranty ends</FieldLabel>
              <Input id="new-warranty" type="date" value={warranty} onChange={(event) => setWarranty(event.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-cost">Purchase cost</FieldLabel>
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
            <Field className="md:col-span-2">
              <FieldLabel htmlFor="new-vendor">Vendor</FieldLabel>
              <Input id="new-vendor" value={vendor} onChange={(event) => setVendor(event.target.value)} autoComplete="organization" />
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

function CustomFieldControl({
  field,
  value,
  onChange,
}: {
  field: CategoryField;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = `custom-${field.key}`;
  const label = field.required ? `${field.label}` : field.label;
  if (field.fieldType === "boolean") {
    return (
      <div className="md:col-span-2">
        <CheckField id={id} label={label} checked={value === "true"} onCheckedChange={(checked) => onChange(checked ? "true" : "false")} />
      </div>
    );
  }
  if (field.fieldType === "select") {
    return (
      <Field>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <OptionSelect
          id={id}
          value={value}
          onValueChange={onChange}
          placeholder="Select"
          options={[
            ...(field.required ? [] : [{ value: "", label: "None" }]),
            ...field.allowedValues.map((item) => ({ value: item, label: item })),
          ]}
        />
      </Field>
    );
  }
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type={field.fieldType === "number" ? "number" : field.fieldType === "date" ? "date" : "text"}
        value={value}
        required={field.required && field.fieldType !== "number"}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
      />
    </Field>
  );
}

function shownValue(field: CategoryField, custom: Record<string, string>) {
  if (Object.prototype.hasOwnProperty.call(custom, field.key)) {
    return custom[field.key] ?? "";
  }
  return defaultRaw(field);
}

function defaultRaw(field: CategoryField) {
  if (!field.defaultJson) {
    return field.fieldType === "boolean" ? "false" : "";
  }
  try {
    const parsed = JSON.parse(field.defaultJson) as unknown;
    if (typeof parsed === "string" || typeof parsed === "number") {
      return String(parsed);
    }
    if (typeof parsed === "boolean") {
      return parsed ? "true" : "false";
    }
  } catch {
    return "";
  }
  return "";
}

function buildCustomFields(fields: CategoryField[], custom: Record<string, string>) {
  const specs: FieldSpec[] = fields.map((field) => ({
    key: field.key,
    label: field.label,
    fieldType: field.fieldType,
    required: field.required,
    allowedValues: field.allowedValues,
    ...(field.defaultJson ? { defaultJson: field.defaultJson } : {}),
    isArchived: false,
  }));
  const drafts = [];
  for (const field of fields) {
    const touched = Object.prototype.hasOwnProperty.call(custom, field.key);
    const raw = touched ? (custom[field.key] ?? "") : defaultRaw(field);
    if (field.fieldType === "boolean") {
      if (!touched && raw !== "true" && !field.required) {
        continue;
      }
      drafts.push({ key: field.key, valueJson: JSON.stringify(raw === "true") });
      continue;
    }
    if (raw.trim() === "") {
      continue;
    }
    if (field.fieldType === "number") {
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) {
        return { ok: false as const, error: `${field.label} must be a number.` };
      }
      drafts.push({ key: field.key, valueJson: JSON.stringify(parsed) });
      continue;
    }
    drafts.push({ key: field.key, valueJson: JSON.stringify(raw.trim()) });
  }
  return validateCustomFields(specs, drafts);
}

/** Whole minor units for a 2-decimal currency. Undefined when the text is not a valid amount. */
function minorUnits(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return undefined;
  }
  const [major, fraction = ""] = trimmed.split(".");
  return Number(major) * 100 + Number(fraction.padEnd(2, "0"));
}

function utcDateMs(iso: string) {
  if (!iso) {
    return undefined;
  }
  const ms = Date.parse(`${iso}T00:00:00.000Z`);
  return Number.isNaN(ms) ? undefined : ms;
}
