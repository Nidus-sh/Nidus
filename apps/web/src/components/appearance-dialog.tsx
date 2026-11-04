import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ACCENT_PRESETS, BrandPreview, ColorField, PRIMARY_PRESETS } from "~/components/brand-color-fields";
import { accentSuggestions, parseHexColor, toHex } from "~/lib/brand-theme";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { FieldGroup } from "~/components/ui/field";

type Colors = { primaryColor: string; accentColor: string };

function normalized(value: string) {
  const rgb = parseHexColor(value);
  return rgb ? toHex(rgb) : null;
}

/**
 * "My colors": the signed-in user's own dashboard colors. Starts from what
 * they see now; a color equal to the company's is stored as "follow the
 * company" so later admin branding changes still reach it. Reset clears the
 * override. While open, `onPreview` repaints the whole app live.
 */
export function AppearanceDialog({
  open,
  onOpenChange,
  company,
  current,
  hasOverride,
  brandName,
  name,
  onPreview,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The company admin branding (the default). */
  company: Colors;
  /** The colors in effect for this user right now. */
  current: Colors;
  hasOverride: boolean;
  brandName: string;
  name: string;
  onPreview: (colors: Colors | null) => void;
}) {
  const save = useMutation(api.profile.setMyAppearance);
  const [primary, setPrimary] = useState(current.primaryColor);
  const [accent, setAccent] = useState(current.accentColor);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setPrimary(current.primaryColor);
      setAccent(current.accentColor);
    }
  }, [open, current.primaryColor, current.accentColor]);

  const primaryHex = normalized(primary);
  const accentHex = normalized(accent);
  const valid = primaryHex !== null && accentHex !== null;

  useEffect(() => {
    if (!open) {
      onPreview(null);
      return;
    }
    if (primaryHex && accentHex) {
      onPreview({ primaryColor: primaryHex, accentColor: accentHex });
    }
  }, [open, primaryHex, accentHex, onPreview]);

  const run = async (colors: { primaryColor: string | null; accentColor: string | null }, message: string) => {
    setBusy(true);
    try {
      await save(colors);
      toast.success(message);
      onOpenChange(false);
    } catch (error) {
      toast.error(readConvexError(error, "Could not save your colors."));
    } finally {
      setBusy(false);
    }
  };

  const followsCompany = primaryHex === normalized(company.primaryColor) && accentHex === normalized(company.accentColor);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>My colors</DialogTitle>
          <DialogDescription>
            Only you see these colors, on every device you sign in on. Without your own colors, you get the company
            branding. Text on your colors is adjusted automatically to stay readable.
          </DialogDescription>
        </DialogHeader>
        <form
          id="appearance-form"
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!valid) return;
            void run(
              {
                primaryColor: primaryHex === normalized(company.primaryColor) ? null : primaryHex,
                accentColor: accentHex === normalized(company.accentColor) ? null : accentHex,
              },
              "Your colors are saved.",
            );
          }}
        >
          <FieldGroup>
            <ColorField
              id="my-primary"
              label="Primary color"
              help="Sidebar and primary buttons."
              value={primary}
              valid={primaryHex !== null}
              presets={[normalized(company.primaryColor) ?? company.primaryColor, ...PRIMARY_PRESETS.filter((p) => p !== normalized(company.primaryColor))]}
              onChange={setPrimary}
            />
            <ColorField
              id="my-accent"
              label="Accent color"
              help="Focus rings, the brand mark, and the dark mode tint. Suggestions work with your primary color."
              value={accent}
              valid={accentHex !== null}
              presets={accentSuggestions(primaryHex ?? company.primaryColor) ?? ACCENT_PRESETS}
              onChange={setAccent}
            />
          </FieldGroup>
          {valid ? (
            <BrandPreview
              primary={primaryHex}
              accent={accentHex}
              name={name}
              brandName={brandName}
              logoUrl={null}
              logoBackground={null}
            />
          ) : null}
        </form>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button
            type="button"
            variant="outline"
            disabled={busy || (!hasOverride && followsCompany)}
            onClick={() => void run({ primaryColor: null, accentColor: null }, "Back to the company colors.")}
          >
            Reset to company default
          </Button>
          <Button type="submit" form="appearance-form" disabled={busy || !valid}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
