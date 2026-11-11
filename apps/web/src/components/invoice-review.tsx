import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { formatMinor, readConvexError, type InvoiceExtraction, type InvoiceExtractionLine } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, Plus, RotateCw, Sparkles, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { OptionSelect } from "~/components/option-select";
import { Section, formatDate } from "~/components/page-kit";
import { ToneBadge } from "~/components/status-badges";
import { SwitchField } from "~/components/switch-field";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import {
  draftProblem,
  initialDrafts,
  unitsFor,
  type LineAction,
  type LineDraft,
  type LineMatch,
} from "~/lib/invoice-review";

type InvoiceSummary = {
  id: Id<"invoices">;
  invoiceNumber: string | null;
  amountMinor: number | null;
  currency: string | null;
  invoiceDate: number | null;
  vendor: string | null;
};

/**
 * Reads the invoice with Claude and lets the person confirm, line by line,
 * which assets to create and which stock to receive. Nothing is created until
 * "Create and link" is pressed, and each create uses the normal mutation.
 */
export function InvoiceReview({ invoice, canWriteAssets, canWriteStock }: { invoice: InvoiceSummary; canWriteAssets: boolean; canWriteStock: boolean }) {
  const state = useQuery(api.invoiceImport.latest, { invoiceId: invoice.id });
  const start = useMutation(api.invoiceImport.start);
  const [starting, setStarting] = useState(false);
  const canWrite = canWriteAssets || canWriteStock;

  if (state === undefined || state === null) return null;
  const extraction = state.extraction;
  if (!state.enabled && !extraction) return null;

  function read() {
    setStarting(true);
    void start({ invoiceId: invoice.id })
      .catch((error: unknown) => toast.error(readConvexError(error, "Could not start reading the invoice.")))
      .finally(() => setStarting(false));
  }

  const readButton = (label: string) =>
    canWrite && state.enabled ? (
      <Button type="button" variant="outline" size="sm" disabled={starting} onClick={read}>
        {starting ? <Spinner /> : label === "Read invoice" ? <Sparkles /> : <RotateCw />}
        {label}
      </Button>
    ) : null;

  if (!extraction) {
    return canWrite ? (
      <Section
        title="Read this invoice"
        description="Pull the line items out of the file, then confirm which assets to create and which stock to receive."
        actions={readButton("Read invoice")}
      >
        <span />
      </Section>
    ) : null;
  }

  if (extraction.status === "reading") {
    return (
      <Section title="Reading the invoice">
        <p className="flex items-center gap-2 rounded-lg border px-4 py-6 text-sm text-muted-foreground">
          <Spinner />
          Pulling out the vendor, totals, and line items{extraction.readBy ? ` with ${extraction.readBy.replace(":", " ")}` : ""}. This
          usually takes under a minute.
        </p>
      </Section>
    );
  }

  if (extraction.status === "failed" || !extraction.result) {
    return (
      <Section title="Read this invoice" actions={readButton("Try again")}>
        <Alert variant="destructive">
          <AlertTitle>The invoice could not be read</AlertTitle>
          <AlertDescription>{extraction.error ?? "Try again, or link items by hand."}</AlertDescription>
        </Alert>
      </Section>
    );
  }

  if (extraction.status === "applied") {
    const summary = extraction.appliedSummary as { assets?: number; stockLines?: number; linked?: number } | null;
    return (
      <Section title="Invoice read" actions={readButton("Read again")}>
        <p className="flex items-center gap-2 rounded-lg border px-4 py-3 text-sm">
          <CheckCircle2 className="size-4 text-primary" />
          Confirmed {formatDate(extraction.createdAt)}: {summary?.assets ?? 0} assets created, {summary?.linked ?? 0} existing assets
          linked, {summary?.stockLines ?? 0} stock lines received.
        </p>
      </Section>
    );
  }

  return (
    <ReviewForm
      key={extraction.id}
      extractionId={extraction.id}
      invoice={invoice}
      result={extraction.result}
      matches={extraction.matches as LineMatch[]}
      canWriteAssets={canWriteAssets}
      canWriteStock={canWriteStock}
      reread={readButton("Read again")}
      readBy={extraction.readBy}
    />
  );
}

function ReviewForm({
  extractionId,
  invoice,
  result,
  matches,
  canWriteAssets,
  canWriteStock,
  reread,
  readBy,
}: {
  extractionId: Id<"invoiceExtractions">;
  invoice: InvoiceSummary;
  result: InvoiceExtraction;
  matches: LineMatch[];
  canWriteAssets: boolean;
  canWriteStock: boolean;
  reread: React.ReactNode;
  readBy: string | null;
}) {
  const categories = useQuery(api.categories.list, {});
  const locations = useQuery(api.locations.list, {});
  const stock = useQuery(api.stock.list, canWriteStock ? {} : "skip");
  const createAsset = useMutation(api.assets.create);
  const link = useMutation(api.invoices.link);
  const createStock = useMutation(api.stock.create);
  const moveStock = useMutation(api.stock.move);
  const setUnitCost = useMutation(api.stock.setUnitCost);
  const setDetails = useMutation(api.invoices.setDetails);
  const markApplied = useMutation(api.invoiceImport.markApplied);

  const [drafts, setDrafts] = useState<LineDraft[]>(() => initialDrafts(result, matches));
  const [locationId, setLocationId] = useState("");
  const missingDetails =
    (result.vendor && !invoice.vendor) ||
    (result.totalMinor !== null && invoice.amountMinor === null) ||
    (result.invoiceDate !== null && invoice.invoiceDate === null);
  const [fillDetails, setFillDetails] = useState(Boolean(missingDetails));
  const [busy, setBusy] = useState(false);
  /** Lines (and asset units) already created, so a retry after an error does not repeat them. */
  const [done, setDone] = useState<Record<string, true>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});

  const assetCategories = useMemo(
    () => (categories?.categories ?? []).filter((row) => row.kind !== "stock" && !row.isArchived),
    [categories],
  );
  const stockCategories = useMemo(
    () => (categories?.categories ?? []).filter((row) => row.kind !== "asset" && !row.isArchived),
    [categories],
  );
  const locationOptions = (locations?.locations ?? [])
    .filter((row) => !("isArchived" in row && row.isArchived))
    .map((row) => ({ value: row.id, label: row.name }));
  const needsLocation = drafts.some((draft, index) => !done[`line:${index}`] && (draft.action === "receive_existing" || draft.action === "receive_new"));

  function update(index: number, patch: Partial<LineDraft>) {
    setDrafts((current) => current.map((draft, at) => (at === index ? { ...draft, ...patch } : draft)));
  }

  async function apply() {
    const problems: Record<number, string> = {};
    drafts.forEach((draft, index) => {
      if (done[`line:${index}`]) return;
      const problem = draftProblem(draft);
      if (problem) problems[index] = problem;
    });
    if (needsLocation && !locationId) {
      toast.error("Choose where the stock is received.");
      return;
    }
    if (Object.keys(problems).length > 0) {
      setErrors(problems);
      toast.error("Fix the highlighted lines first.");
      return;
    }
    setBusy(true);
    setErrors({});
    const finished: Record<string, true> = { ...done };
    const failed: Record<number, string> = {};
    const counts = { assets: 0, linked: 0, stockLines: 0 };
    const currency = result.currency;
    for (const [index, draft] of drafts.entries()) {
      const line = result.lines[index]!;
      if (finished[`line:${index}`] || draft.action === "skip") continue;
      try {
        if (draft.action === "create_assets") {
          for (const [unitIndex, unit] of draft.units.entries()) {
            const key = `unit:${index}:${unitIndex}`;
            if (finished[key]) continue;
            const created = await createAsset({
              assetTag: unit.tag.trim(),
              categoryId: draft.categoryId as Id<"categories">,
              name: draft.name.trim(),
              condition: "new",
              status: "in_stock",
              serials: unit.serial.trim() ? [{ serialRaw: unit.serial.trim(), isPrimary: true }] : [],
              customFields: [],
              ...(line.manufacturer ? { make: line.manufacturer } : {}),
              ...(line.model ? { model: line.model } : {}),
              ...(locationId ? { locationId: locationId as Id<"locations"> } : {}),
              ...(result.invoiceDate !== null ? { purchaseDate: result.invoiceDate } : {}),
              ...(line.unitPriceMinor !== null && currency ? { purchaseCostMinor: line.unitPriceMinor, purchaseCurrency: currency } : {}),
              ...(result.vendor ? { vendor: result.vendor } : {}),
            });
            await link({ invoiceId: invoice.id, assetId: created.assetId });
            finished[key] = true;
            counts.assets += 1;
          }
        } else if (draft.action === "link_assets") {
          for (const existing of matches[index]?.existingAssets ?? []) {
            await link({ invoiceId: invoice.id, assetId: existing.assetId as Id<"assets"> });
            counts.linked += 1;
          }
        } else {
          let stockItemId = draft.stockItemId as Id<"stockItems">;
          const quantity = Number(draft.quantity);
          if (draft.action === "receive_new") {
            const created = await createStock({
              sku: draft.sku.trim(),
              name: draft.name.trim(),
              ...(draft.categoryId ? { categoryId: draft.categoryId as Id<"categories"> } : {}),
              ...(draft.setUnitCost && line.unitPriceMinor !== null && currency
                ? { unitCostMinor: line.unitPriceMinor, unitCurrency: currency }
                : {}),
            });
            stockItemId = created.stockItemId;
          } else if (draft.setUnitCost && line.unitPriceMinor !== null && currency) {
            // A location-scoped person cannot change item-wide costs; receiving still goes ahead.
            await setUnitCost({ stockItemId, unitCostMinor: line.unitPriceMinor, unitCurrency: currency }).catch(() => undefined);
          }
          await moveStock({
            stockItemId,
            movementType: "receipt",
            quantity,
            toLocationId: locationId as Id<"locations">,
            reason: `Invoice ${result.invoiceNumber ?? invoice.invoiceNumber ?? ""}`.trim(),
            idempotencyKey: `invoice-read:${extractionId}:${index}`,
            // The receipt records its invoice, so the month-end report can trace issued stock back to it.
            invoiceId: invoice.id,
          });
          await link({ invoiceId: invoice.id, stockItemId });
          counts.stockLines += 1;
        }
        finished[`line:${index}`] = true;
      } catch (error) {
        failed[index] = readConvexError(error, "Could not create this line.");
      }
    }
    setDone(finished);
    if (Object.keys(failed).length > 0) {
      setErrors(failed);
      setBusy(false);
      toast.error("Some lines were not created. Fix them and press Create again; finished lines are not repeated.");
      return;
    }
    try {
      if (fillDetails) {
        const useTotal = invoice.amountMinor === null && result.totalMinor !== null && result.currency;
        await setDetails({
          invoiceId: invoice.id,
          amountMinor: useTotal ? result.totalMinor : invoice.amountMinor,
          currency: useTotal ? result.currency : invoice.currency,
          invoiceDate: invoice.invoiceDate ?? result.invoiceDate,
          vendor: invoice.vendor ?? result.vendor,
        }).catch(() => undefined);
      }
      await markApplied({ extractionId, summaryJson: JSON.stringify(counts) });
      toast.success(`Created ${counts.assets} assets and received ${counts.stockLines} stock lines.`);
    } catch (error) {
      toast.error(readConvexError(error, "Items were created, but the review could not be closed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title="Review what was read"
      description={`Check each line. Nothing is created until you press Create and link.${readBy ? ` Read by ${readBy.replace(":", " ")}.` : ""}`}
      actions={reread}
    >
      <div className="flex flex-col gap-4 rounded-lg border p-4">
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span>
            <span className="text-muted-foreground">Vendor </span>
            {result.vendor ?? "—"}
          </span>
          <span>
            <span className="text-muted-foreground">Number </span>
            {result.invoiceNumber ?? "—"}
          </span>
          <span>
            <span className="text-muted-foreground">Date </span>
            {result.invoiceDate !== null ? formatDate(result.invoiceDate) : "—"}
          </span>
          <span>
            <span className="text-muted-foreground">Total </span>
            {result.totalMinor !== null && result.currency ? formatMinor(result.totalMinor, result.currency) : "—"}
          </span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="review-location">Receive at</FieldLabel>
            <OptionSelect
              id="review-location"
              value={locationId}
              onValueChange={setLocationId}
              placeholder={needsLocation ? "Choose a location" : "No location"}
              options={[{ value: "", label: "No location" }, ...locationOptions]}
            />
          </Field>
          {missingDetails ? (
            <div className="flex items-end">
              <SwitchField
                id="review-fill"
                label="Fill in the invoice's vendor, date, and total"
                checked={fillDetails}
                onCheckedChange={setFillDetails}
              />
            </div>
          ) : null}
        </div>
      </div>

      {result.lines.length === 0 ? (
        <p className="rounded-lg border px-4 py-6 text-center text-sm text-muted-foreground">No line items were found on this invoice.</p>
      ) : (
        result.lines.map((line, index) => (
          <LineCard
            key={index}
            index={index}
            line={line}
            match={matches[index]}
            draft={drafts[index]!}
            currency={result.currency}
            done={Boolean(done[`line:${index}`])}
            error={errors[index] ?? null}
            assetCategories={assetCategories}
            stockCategories={stockCategories}
            stockItems={stock?.items ?? []}
            canWriteAssets={canWriteAssets}
            canWriteStock={canWriteStock}
            onChange={(patch) => update(index, patch)}
          />
        ))
      )}

      <div className="flex justify-end">
        <Button type="button" disabled={busy || result.lines.length === 0} onClick={() => void apply()}>
          {busy ? <Spinner /> : <CheckCircle2 />}
          Create and link
        </Button>
      </div>
    </Section>
  );
}

const ACTION_LABELS: Record<LineAction, string> = {
  create_assets: "Create assets",
  link_assets: "Link the existing assets",
  receive_existing: "Receive into a stock item",
  receive_new: "New stock item",
  skip: "Skip",
};

function LineCard({
  index,
  line,
  match,
  draft,
  currency,
  done,
  error,
  assetCategories,
  stockCategories,
  stockItems,
  canWriteAssets,
  canWriteStock,
  onChange,
}: {
  index: number;
  line: InvoiceExtractionLine;
  match: LineMatch | undefined;
  draft: LineDraft;
  currency: string | null;
  done: boolean;
  error: string | null;
  assetCategories: Array<{ id: string; name: string }>;
  stockCategories: Array<{ id: string; name: string }>;
  stockItems: Array<{ id: string; sku: string; name: string }>;
  canWriteAssets: boolean;
  canWriteStock: boolean;
  onChange: (patch: Partial<LineDraft>) => void;
}) {
  const actions: LineAction[] = [
    ...(canWriteAssets ? (["create_assets"] as const) : []),
    ...(canWriteAssets && (match?.existingAssets.length ?? 0) > 0 ? (["link_assets"] as const) : []),
    ...(canWriteStock ? (["receive_existing", "receive_new"] as const) : []),
    "skip",
  ];
  const price = line.unitPriceMinor !== null && currency ? formatMinor(line.unitPriceMinor, currency) : null;

  return (
    <div className={`flex flex-col gap-3 rounded-lg border p-4 ${error ? "border-destructive" : ""} ${done ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-medium">{line.description}</div>
          <div className="text-sm text-muted-foreground">
            {[
              `Qty ${line.quantity}`,
              price ? `${price} each` : null,
              line.partNumber ? `Part ${line.partNumber}` : null,
              line.serialNumbers.length ? `${line.serialNumbers.length} serial${line.serialNumbers.length === 1 ? "" : "s"}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ToneBadge tone={line.kind === "asset" ? "info" : line.kind === "stock" ? "good" : "neutral"}>
            {line.kind === "asset" ? "Asset" : line.kind === "stock" ? "Stock" : "Not inventory"}
          </ToneBadge>
          {done ? (
            <ToneBadge tone="good">Done</ToneBadge>
          ) : (
            <OptionSelect
              ariaLabel={`What to do with ${line.description}`}
              className="w-56"
              value={draft.action}
              onValueChange={(value) => {
                const action = value as LineAction;
                onChange({
                  action,
                  ...(action === "create_assets" && draft.units.length === 0 ? { units: unitsFor(line, match) } : {}),
                  ...(action === "receive_existing" && !draft.stockItemId && match?.stockItem ? { stockItemId: match.stockItem.id } : {}),
                  ...((action === "receive_new" || action === "receive_existing" || action === "create_assets") &&
                  draft.categoryId &&
                  !(action === "create_assets" ? assetCategories : stockCategories).some((row) => row.id === draft.categoryId)
                    ? { categoryId: "" }
                    : {}),
                });
              }}
              options={actions.map((action) => ({ value: action, label: ACTION_LABELS[action] }))}
            />
          )}
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {!done && draft.action === "link_assets" ? (
        <p className="text-sm text-muted-foreground">
          Already in Nidus: {(match?.existingAssets ?? []).map((row) => `${row.assetTag} (${row.serial})`).join(", ")}. They will be linked
          to this invoice.
        </p>
      ) : null}

      {!done && draft.action === "create_assets" ? (
        <div className="flex flex-col gap-3">
          {(match?.existingAssets.length ?? 0) > 0 ? (
            <p className="text-sm text-muted-foreground">
              Skipped serials already in Nidus: {match!.existingAssets.map((row) => `${row.serial} → ${row.assetTag}`).join(", ")}.
            </p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel>Name</FieldLabel>
              <Input value={draft.name} maxLength={120} onChange={(event) => onChange({ name: event.target.value })} />
            </Field>
            <Field>
              <FieldLabel>Category</FieldLabel>
              <OptionSelect
                value={draft.categoryId}
                onValueChange={(value) => onChange({ categoryId: value })}
                placeholder="Choose a category"
                options={assetCategories.map((row) => ({ value: row.id, label: row.name }))}
              />
            </Field>
          </div>
          <div className="flex flex-col gap-2">
            {draft.units.map((unit, unitIndex) => (
              <div key={unitIndex} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
                <Input
                  aria-label={`Asset tag ${unitIndex + 1}`}
                  placeholder="Asset tag"
                  value={unit.tag}
                  onChange={(event) =>
                    onChange({ units: draft.units.map((row, at) => (at === unitIndex ? { ...row, tag: event.target.value } : row)) })
                  }
                />
                <Input
                  aria-label={`Serial ${unitIndex + 1}`}
                  placeholder="Serial (optional)"
                  value={unit.serial}
                  onChange={(event) =>
                    onChange({ units: draft.units.map((row, at) => (at === unitIndex ? { ...row, serial: event.target.value } : row)) })
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove unit ${unitIndex + 1}`}
                  onClick={() => onChange({ units: draft.units.filter((_, at) => at !== unitIndex) })}
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() => onChange({ units: [...draft.units, { tag: "", serial: "" }] })}
            >
              <Plus />
              Add unit
            </Button>
          </div>
        </div>
      ) : null}

      {!done && (draft.action === "receive_existing" || draft.action === "receive_new") ? (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem]">
          {draft.action === "receive_existing" ? (
            <Field className="sm:col-span-2">
              <FieldLabel>Stock item</FieldLabel>
              <OptionSelect
                value={draft.stockItemId}
                onValueChange={(value) => onChange({ stockItemId: value })}
                placeholder="Choose a stock item"
                options={stockItems.map((item) => ({ value: item.id, label: `${item.sku} · ${item.name}` }))}
              />
              {match?.stockItem && !match.stockItem.exactSku && draft.stockItemId === match.stockItem.id ? (
                <span className="text-xs text-muted-foreground">Suggested by name. Check it is the same item.</span>
              ) : null}
            </Field>
          ) : (
            <>
              <Field>
                <FieldLabel>SKU</FieldLabel>
                <Input value={draft.sku} onChange={(event) => onChange({ sku: event.target.value.toUpperCase() })} />
              </Field>
              <Field>
                <FieldLabel>Name</FieldLabel>
                <Input value={draft.name} maxLength={120} onChange={(event) => onChange({ name: event.target.value })} />
              </Field>
            </>
          )}
          <Field>
            <FieldLabel>Quantity</FieldLabel>
            <Input inputMode="numeric" value={draft.quantity} onChange={(event) => onChange({ quantity: event.target.value })} />
          </Field>
          {draft.action === "receive_new" ? (
            <Field className="sm:col-span-2">
              <FieldLabel>Category (optional)</FieldLabel>
              <OptionSelect
                value={draft.categoryId}
                onValueChange={(value) => onChange({ categoryId: value })}
                options={[{ value: "", label: "None" }, ...stockCategories.map((row) => ({ value: row.id, label: row.name }))]}
              />
            </Field>
          ) : null}
          {price ? (
            <div className="flex items-end sm:col-span-3">
              <SwitchField
                id={`review-unit-cost-${index}`}
                label={`Set the unit cost to ${price}`}
                checked={draft.setUnitCost}
                onCheckedChange={(checked) => onChange({ setUnitCost: checked })}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
