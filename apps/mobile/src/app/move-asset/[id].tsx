import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { LocationPicker, ScanLocationRow } from "~/components/pickers";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, InfoRow, Loading, Section } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";

export default function MoveAssetSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const assetId = id as Id<"assets">;
  const router = useRouter();
  const asset = useLive(api.assets.get, { assetId });
  const move = useMutation(api.assets.moveToLocation);
  const [locationId, setLocationId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!asset.data) return <Loading />;
  return (
    <>
      <SheetHeader
        title="Move"
        confirm="Move"
        busy={busy}
        disabled={!locationId}
        onConfirm={() =>
          void (async () => {
            if (!locationId) return;
            setBusy(true);
            try {
              await move({ assetIds: [assetId], toLocationId: locationId as Id<"locations">, note: note.trim() || undefined });
              router.back();
            } catch (caught) {
              setError(errorMessage(caught));
            } finally {
              setBusy(false);
            }
          })()
        }
      />
      <FormScreen>
        <Section>
          <InfoRow label="Asset" value={asset.data.name} />
          <InfoRow label="Now at" value={asset.data.locationName ?? "No location"} />
        </Section>
        <Section>
          <LocationPicker value={locationId} onChange={setLocationId} exclude={asset.data.locationId} noneLabel="Move to…" />
          <ScanLocationRow onLocation={setLocationId} onError={setError} />
          <Field placeholder="Note" multiline onChangeText={setNote} />
        </Section>
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
