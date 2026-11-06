import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ACCENT_PRESETS, BrandPreview, ColorField, PRIMARY_PRESETS } from "~/components/brand-color-fields";
import { accentSuggestions, parseHexColor, toHex } from "~/lib/brand-theme";
import type { MyColorsValue } from "~/lib/my-colors";
import { Button } from "~/components/ui/button";
import { FieldGroup } from "~/components/ui/field";

function normalized(value: string) {
  const rgb = parseHexColor(value);
  return rgb ? toHex(rgb) : null;
}

/**
 * "My colors": the signed-in user's own dashboard colors, inline on the
 * Profile page. Starts from what they see now; a color equal to the
 * company's is stored as "follow the company" so later admin branding
 * changes still reach it. Reset clears the override. While the draft differs
 * from what is saved, `onPreview` repaints the whole app live; leaving the
 * page drops an unsaved preview.
 */
export function MyColorsForm({ company, current, hasOverride, brandName, name, onPreview }: MyColorsValue) {
  const save = useMutation(api.profile.setMyAppearance);
  const [primary, setPrimary] = useState(current.primaryColor);
  const [accent, setAccent] = useState(current.accentColor);
  const [busy, setBusy] = useState(false);

  // Follow saved changes (including from another device) when there is no draft.
  useEffect(() => {
    setPrimary(current.primaryColor);
    setAccent(current.accentColor);
  }, [current.primaryColor, current.accentColor]);

  const primaryHex = normalized(primary);
  const accentHex = normalized(accent);
  const valid = primaryHex !== null && accentHex !== null;
  const dirty = primaryHex !== normalized(current.primaryColor) || accentHex !== normalized(current.accentColor);

  useEffect(() => {
    onPreview(dirty && primaryHex && accentHex ? { primaryColor: primaryHex, accentColor: accentHex } : null);
  }, [dirty, primaryHex, accentHex, onPreview]);

  useEffect(() => () => onPreview(null), [onPreview]);

  const run = async (colors: { primaryColor: string | null; accentColor: string | null }, message: string) => {
    setBusy(true);
    try {
      await save(colors);
      toast.success(message);
    } catch (error) {
      toast.error(readConvexError(error, "Could not save your colors."));
    } finally {
      setBusy(false);
    }
  };

  const followsCompany = primaryHex === normalized(company.primaryColor) && accentHex === normalized(company.accentColor);

  return (
    <form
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
        <BrandPreview primary={primaryHex} accent={accentHex} name={name} brandName={brandName} logoUrl={null} logoBackground={null} />
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !valid || !dirty}>
          Save colors
        </Button>
        {dirty ? (
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setPrimary(current.primaryColor);
              setAccent(current.accentColor);
            }}
          >
            Discard changes
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
          disabled={busy || (!hasOverride && followsCompany)}
          onClick={() => void run({ primaryColor: null, accentColor: null }, "Back to the company colors.")}
        >
          Reset to company default
        </Button>
      </div>
    </form>
  );
}
