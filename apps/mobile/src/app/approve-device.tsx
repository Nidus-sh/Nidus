import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Picker } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, InfoRow, Loading, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";

/** Approve a discovered device as a new asset, or link it to the asset it matches. */
export default function ApproveDeviceSheet() {
  const { id, bucket } = useLocalSearchParams<{ id: string; bucket: string }>();
  const router = useRouter();
  const queue = useLive(api.discovery.queue, { bucket: (bucket ?? "new") as never });
  const categories = useLive(api.categories.list, {});
  const decide = useMutation(api.discovery.decide);
  const device = queue.data?.candidates.find((row) => row.id === id);
  const [linkExisting, setLinkExisting] = useState<boolean | null>(null);
  const [categoryId, setCategoryId] = useState("");
  const [tag, setTag] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const assetCategories = (categories.data?.categories ?? []).filter((c) => (c.kind === "asset" || c.kind === "both") && !c.isArchived);
  const linking = linkExisting ?? !!device?.proposedAssetId;

  useEffect(() => {
    if (!categoryId && assetCategories.length === 1) setCategoryId(assetCategories[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories.data]);

  if (!device) return <Loading />;
  return (
    <>
      <SheetHeader
        title="Approve device"
        confirm="Approve"
        busy={busy}
        disabled={linking ? !device.proposedAssetId : !categoryId}
        onConfirm={() =>
          void (async () => {
            setBusy(true);
            try {
              const candidateId = device.id as Id<"discoveryCandidates">;
              if (linking) await decide({ candidateId, decision: "approve_link", assetId: device.proposedAssetId as Id<"assets"> });
              else await decide({ candidateId, decision: "approve_create", categoryId: categoryId as Id<"categories">, assetTag: tag.trim() || undefined });
              router.back();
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
          <InfoRow label="Device" value={device.displayName} />
          {device.serialRaw ? <InfoRow label="Serial" value={device.serialRaw} /> : null}
        </Section>
        {device.proposedAssetId ? (
          <Section>
            <Picker selectedValue={linking ? "link" : "create"} onValueChange={(value) => setLinkExisting(value === "link")}>
              <Picker.Item label="Create asset" value="create" />
              <Picker.Item label={`Link to ${device.proposedAssetTag ?? "match"}`} value="link" />
            </Picker>
          </Section>
        ) : null}
        {!linking ? (
          <Section>
            <Picker selectedValue={categoryId} onValueChange={(value) => setCategoryId(String(value))}>
              <Picker.Item label="Category: choose…" value="" />
              {assetCategories.map((c) => (
                <Picker.Item key={c.id} label={`Category: ${c.name}`} value={c.id} />
              ))}
            </Picker>
            <Field placeholder="Asset tag (optional)" autoCapitalize="characters" autoCorrect={false} onChangeText={setTag} />
            <SectionFooter>
              <Note>Leave the tag empty to use the next one.</Note>
            </SectionFooter>
          </Section>
        ) : null}
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
