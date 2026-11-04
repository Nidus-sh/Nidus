import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { ASSET_TAG_MAX, assetLabelPayload, canonicalAssetTag, readConvexError } from "@itam/shared";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

/** Same rules as the server (`requireNewAssetTag`), so most mistakes show before saving. */
export function checkAssetTagDraft(raw: string): { ok: true; tag: string } | { ok: false; message: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, message: "Enter an asset tag." };
  }
  if (trimmed.length > ASSET_TAG_MAX) {
    return { ok: false, message: `Asset tags are ${ASSET_TAG_MAX} characters or fewer.` };
  }
  const tag = canonicalAssetTag(trimmed);
  return tag ? { ok: true, tag } : { ok: false, message: "Asset tags use letters, numbers, and . _ / -." };
}

/**
 * Change an asset's tag. The tag is what the QR code on its label holds, so
 * the dialog shows the new QR text, and old labels keep scanning to the asset.
 */
export function EditAssetTagDialog({
  open,
  onOpenChange,
  assetId,
  currentTag,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assetId: Id<"assets">;
  currentTag: string;
}) {
  const updateTag = useMutation(api.assets.updateTag);
  const [draft, setDraft] = useState(currentTag);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(currentTag);
      setError(null);
    }
  }, [open, currentTag]);

  const checked = checkAssetTagDraft(draft);
  const unchanged = checked.ok && checked.tag === currentTag;

  async function save(tag: string) {
    setPending(true);
    setError(null);
    try {
      const result = await updateTag({ assetId, assetTag: tag });
      onOpenChange(false);
      if (result.changed) {
        toast.success(`Tag changed to ${result.assetTag}. Labels with ${result.previousTag} still scan to this asset.`);
      }
    } catch (caught) {
      setError(readConvexError(caught, "The tag could not be saved."));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (pending ? undefined : onOpenChange(next))}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!checked.ok) {
              setError(checked.message);
              return;
            }
            void save(checked.tag);
          }}
        >
          <DialogHeader>
            <DialogTitle>Edit asset tag</DialogTitle>
            <DialogDescription>
              The tag is printed on the label and is exactly what its QR code holds. Labels printed with the old tag
              keep scanning to this asset.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor="edit-asset-tag">Asset tag</FieldLabel>
            <Input
              id="edit-asset-tag"
              className="font-mono uppercase"
              value={draft}
              maxLength={ASSET_TAG_MAX + 10}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              onChange={(event) => {
                setDraft(event.target.value);
                setError(null);
              }}
            />
            <FieldDescription>
              {checked.ok
                ? `QR code: ${assetLabelPayload(checked.tag)}. Unique in this company, ${ASSET_TAG_MAX} characters max.`
                : `Letters, numbers, and . _ / -, ${ASSET_TAG_MAX} characters max. Saved in capitals.`}
            </FieldDescription>
            {error ? <FieldError>{error}</FieldError> : null}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || unchanged || draft.trim().length === 0}>
              {pending ? "Saving…" : "Save tag"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
