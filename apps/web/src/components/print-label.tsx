import { api } from "@itam/convex/api";
import {
  DEFAULT_LABEL_SIZE_ID,
  LABEL_COPIES_MAX,
  LABEL_SIZE_IDS,
  LABEL_SIZES,
  buildLabelSheet,
  isLabelSizeId,
  type LabelContent,
  type LabelSizeId,
} from "@itam/shared";
import { useQuery } from "convex/react";
import { PrinterIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";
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
            In the print dialog pick the Dymo printer, set the paper to {size.id} ({size.nominal}), margins none,
            scale 100%, and turn off fit to page.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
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
            <FieldLabel htmlFor={copiesFieldId}>Copies of each label</FieldLabel>
            <Input
              id={copiesFieldId}
              type="number"
              inputMode="numeric"
              min={1}
              max={LABEL_COPIES_MAX}
              value={copies}
              onChange={(event) => setCopies(event.target.value)}
            />
            <FieldDescription>Up to {LABEL_COPIES_MAX}. Each label prints on its own page.</FieldDescription>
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
