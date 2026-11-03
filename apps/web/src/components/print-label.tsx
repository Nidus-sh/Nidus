import { api } from "@itam/convex/api";
import {
  DEFAULT_LABEL_SIZE_ID,
  LABEL_COPIES_MAX,
  LABEL_SIZE_IDS,
  LABEL_SIZES,
  buildLabelSheet,
  isLabelSizeId,
  labelPageInches,
  labelsPerPage,
  isPairedLabelSize,
  labelSheetCounts,
  type LabelContent,
  type LabelSizeId,
} from "@itam/shared";
import { useQuery } from "convex/react";
import { PrinterIcon } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { OptionSelect } from "~/components/option-select";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

const SIZE_KEY = "itam.labelSize.v1";

const SIZE_OPTIONS = LABEL_SIZE_IDS.map((id) => ({
  value: id,
  label: `${LABEL_SIZES[id].name} — ${LABEL_SIZES[id].nominal}`,
}));

function readStoredSize(): LabelSizeId {
  try {
    const stored = window.localStorage.getItem(SIZE_KEY);
    return isLabelSizeId(stored) ? stored : DEFAULT_LABEL_SIZE_ID;
  } catch {
    return DEFAULT_LABEL_SIZE_ID;
  }
}

/**
 * Prints a label sheet from a hidden iframe so only the labels print. The
 * sheet's `@page` rule sets the exact Dymo size with no margin.
 */
function printHtml(html: string) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;";
  let removed = false;
  const remove = () => {
    if (!removed) {
      removed = true;
      frame.remove();
    }
  };
  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) {
      remove();
      return;
    }
    win.addEventListener("afterprint", () => window.setTimeout(remove, 500));
    win.focus();
    win.print();
    // Fallback cleanup for browsers that do not fire afterprint.
    window.setTimeout(remove, 60_000);
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}

const PREVIEW_PX_PER_IN = 96;
const PREVIEW_MAX_PX = 260;

/**
 * Screen preview of the first label as it will print. The sheet is plain
 * HTML with no scripts and loads in a fully sandboxed iframe. On 2-up stock
 * the page is turned a quarter turn so the labels read the way they do once
 * peeled off the roll. Paired stock (30333) shows one item's pair: the QR
 * label above the name label.
 */
export function LabelPreview({
  label,
  sizeId,
  copies,
  brand,
}: {
  label: LabelContent;
  sizeId: LabelSizeId;
  copies: number;
  brand?: string;
}) {
  const across = labelsPerPage(sizeId);
  const paired = isPairedLabelSize(sizeId);
  const html = useMemo(() => {
    const sheet = buildLabelSheet({
      labels: [label],
      sizeId,
      copies: paired ? 1 : Math.min(across, Math.max(1, copies || 1)),
      brand,
      title: "Label preview",
    });
    return sheet.ok ? sheet.html : null;
  }, [label, sizeId, copies, brand, across, paired]);
  if (!html) return null;
  const page = labelPageInches(sizeId);
  const pageW = page.widthIn * PREVIEW_PX_PER_IN;
  const pageH = page.heightIn * PREVIEW_PX_PER_IN;
  const rotated = across > 1;
  const shownW = rotated ? pageH : pageW;
  const shownH = rotated ? pageW : pageH;
  const scale = Math.min(PREVIEW_MAX_PX / shownW, 3);
  const size = LABEL_SIZES[sizeId];
  return (
    <figure className="flex flex-col items-center gap-2" data-testid="label-preview" data-size={sizeId}>
      <div
        className="relative overflow-hidden rounded-sm bg-white shadow-sm ring-1 ring-border"
        style={{ width: shownW * scale, height: shownH * scale }}
      >
        <iframe
          title={`Preview of the ${size.id} label`}
          sandbox=""
          srcDoc={html}
          scrolling="no"
          tabIndex={-1}
          className="pointer-events-none absolute left-0 top-0 origin-top-left border-0"
          style={{
            width: pageW,
            height: pageH,
            transform: rotated
              ? `translateX(${shownW * scale}px) rotate(90deg) scale(${scale})`
              : `scale(${scale})`,
          }}
        />
      </div>
      <figcaption className="text-center text-xs text-muted-foreground">
        {size.id} · {size.nominal}
        {paired
          ? " · QR label + name label, shown as peeled"
          : rotated
            ? ` · ${across} labels across the roll, shown as peeled`
            : ""}
      </figcaption>
    </figure>
  );
}

export function PrintLabelButton({
  labels,
  label = "Print label",
  disabled,
}: {
  labels: LabelContent[];
  label?: string;
  disabled?: boolean;
}) {
  const access = useQuery(api.authz.getMyAccess, {});
  const [open, setOpen] = useState(false);
  const [sizeId, setSizeId] = useState<LabelSizeId>(DEFAULT_LABEL_SIZE_ID);
  const [copies, setCopies] = useState("1");
  const sizeFieldId = useId();
  const copiesFieldId = useId();
  const brand = access?.company?.brandName || access?.company?.name || undefined;

  useEffect(() => {
    setSizeId(readStoredSize());
  }, []);

  function print() {
    const sheet = buildLabelSheet({
      labels,
      sizeId,
      copies: Number(copies),
      brand,
      title: labels.length === 1 ? labels[0].payload : `${labels.length} labels`,
    });
    if (!sheet.ok) {
      toast.error(sheet.error);
      return;
    }
    if (sheet.rejected.length > 0) {
      toast.warning(`Skipped ${sheet.rejected.length} label(s) with unsupported characters.`);
    }
    try {
      window.localStorage.setItem(SIZE_KEY, sizeId);
    } catch {
      // Private mode: the size just is not remembered.
    }
    printHtml(sheet.html);
    setOpen(false);
  }

  const size = LABEL_SIZES[sizeId];
  const across = labelsPerPage(sizeId);
  const paired = isPairedLabelSize(sizeId);
  const page = labelPageInches(sizeId);
  const counts = labelSheetCounts(sizeId, labels.length, Number(copies));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={disabled || labels.length === 0}>
          <PrinterIcon />
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{labels.length === 1 ? "Print label" : `Print ${labels.length} labels`}</DialogTitle>
          <DialogDescription>
            In the print dialog pick the Dymo printer, set the paper to {size.id} ({size.nominal}
            {across > 1 ? `, ${across}-up` : ""}), margins none, scale 100%, and turn off fit to page.
            {paired
              ? ` Each ${page.widthIn}" x ${page.heightIn}" page is one pair: a QR label and a name label.`
              : across > 1
                ? ` Each ${page.widthIn}" x ${page.heightIn}" page prints ${across} labels side by side.`
                : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          {labels[0] ? <LabelPreview label={labels[0]} sizeId={sizeId} copies={Number(copies)} brand={brand} /> : null}
          <Field>
            <FieldLabel htmlFor={sizeFieldId}>Label size</FieldLabel>
            <OptionSelect
              id={sizeFieldId}
              value={sizeId}
              onValueChange={(value) => {
                if (isLabelSizeId(value)) setSizeId(value);
              }}
              options={SIZE_OPTIONS}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={copiesFieldId}>{paired ? "Copies of each pair" : "Copies of each label"}</FieldLabel>
            <Input
              id={copiesFieldId}
              type="number"
              inputMode="numeric"
              min={1}
              max={LABEL_COPIES_MAX}
              value={copies}
              onChange={(event) => setCopies(event.target.value)}
            />
            <FieldDescription data-testid="label-page-count">
              Up to {LABEL_COPIES_MAX}.{" "}
              {paired
                ? "Each copy prints one QR label and one name label."
                : across > 1
                  ? `Labels fill the page ${across} at a time.`
                  : "Each label prints on its own page."}{" "}
              Prints {counts.pages} {counts.pages === 1 ? "page" : "pages"}
              {counts.labels !== counts.pages ? ` (${counts.labels} labels)` : ""}.
            </FieldDescription>
          </Field>
        </div>
        <DialogFooter>
          <Button type="button" onClick={print}>
            <PrinterIcon />
            Print
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
