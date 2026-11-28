import { api } from "@itam/convex/api";
import { useConvex } from "convex/react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { AssetRow } from "~/components/rows";
import { SheetHeader } from "~/components/sheet";
import { Field, FormScreen, Section } from "~/components/ui";
import { deliverPick } from "~/lib/pick-bus";

type Asset = { id: string; name: string; assetTag: string; status: string; categoryName: string; assigneeName: string | null; locationName: string | null };

/** Choose an asset and hand it back to the opener. `exclude` is a comma-separated id list. */
export default function AssetPickerSheet() {
  const params = useLocalSearchParams<{ exclude?: string }>();
  const router = useRouter();
  const convex = useConvex();
  const exclude = new Set((params.exclude ?? "").split(",").filter(Boolean));
  const [term, setTerm] = useState("");
  const [assets, setAssets] = useState<Asset[]>([]);
  useEffect(() => () => deliverPick(null), []);
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void convex
        .query(api.assets.listPage, { query: term.trim() || undefined, paginationOpts: { numItems: 30, cursor: null } })
        .then((page) => !cancelled && setAssets(page.page as unknown as Asset[]))
        .catch(() => undefined);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, convex]);
  return (
    <>
      <SheetHeader title="Choose asset" />
      <FormScreen>
        <Section>
          <Field placeholder="Tag, serial, name or model" autoCapitalize="none" autoCorrect={false} onChangeText={setTerm} autoFocus />
          {assets
            .filter((asset) => !exclude.has(asset.id))
            .map((asset) => (
              <AssetRow
                key={asset.id}
                asset={asset}
                onPress={() => {
                  deliverPick({ id: asset.id, name: asset.name, assetTag: asset.assetTag });
                  router.back();
                }}
              />
            ))}
        </Section>
      </FormScreen>
    </>
  );
}
