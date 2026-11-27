import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { useConvex } from "convex/react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert } from "react-native";
import { AssetRow } from "~/components/rows";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, Loading, NavRow, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";

type Asset = { id: string; name: string; assetTag: string; status: string; categoryName: string; assigneeName: string | null; locationName: string | null; locationId: string | null };
const MAX_ASSETS = 100;

/** Find assets and move them all to this location. */
export default function AddAssetsHereSheet() {
  const { locationId } = useLocalSearchParams<{ locationId: string }>();
  const router = useRouter();
  const convex = useConvex();
  const all = useLive(api.locations.list, {});
  const move = useMutation(api.assets.moveToLocation);
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<Asset[]>([]);
  const [picked, setPicked] = useState<Asset[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const location = all.data?.locations.find((row) => row.id === locationId);

  useEffect(() => {
    const query = term.trim();
    if (!query) return setResults([]);
    let cancelled = false;
    const timer = setTimeout(() => {
      void convex
        .query(api.assets.listPage, { query, paginationOpts: { numItems: 25, cursor: null } })
        .then((page) => !cancelled && setResults(page.page as unknown as Asset[]))
        .catch(() => undefined);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, convex]);

  if (!location) return <Loading />;
  const pickedIds = new Set(picked.map((asset) => asset.id));
  const shown = results.filter((asset) => asset.locationId !== locationId && !pickedIds.has(asset.id));

  return (
    <>
      <SheetHeader
        title={`Add to ${location.name}`}
        confirm={picked.length > 1 ? `Move ${picked.length}` : "Move"}
        busy={busy}
        disabled={picked.length === 0}
        onConfirm={() =>
          void (async () => {
            setBusy(true);
            try {
              const result = await move({ assetIds: picked.map((a) => a.id as Id<"assets">), toLocationId: locationId as Id<"locations">, note: note.trim() || undefined });
              const moved = (result as { moved?: number } | null)?.moved ?? picked.length;
              Alert.alert(moved === 1 ? "Moved 1 asset here." : `Moved ${moved} assets here.`);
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
        {picked.length > 0 ? (
          <Section title={`Moving here (${picked.length})`}>
            {picked.map((asset) => (
              <AssetRow key={asset.id} asset={asset} onPress={() => setPicked((rows) => rows.filter((row) => row.id !== asset.id))} />
            ))}
            <Field placeholder="Note (optional)" multiline onChangeText={setNote} />
            <SectionFooter>
              <Note>Tap an asset to take it off the list.</Note>
            </SectionFooter>
          </Section>
        ) : null}
        <Section title="Find assets">
          <Field placeholder="Tag, serial, or name" autoCapitalize="none" autoCorrect={false} onChangeText={setTerm} autoFocus />
          {!term.trim() ? <NavRow title="Search by tag, serial, or name." /> : shown.length === 0 ? <NavRow title="No matching assets." /> : null}
          {shown.map((asset) => (
            <AssetRow key={asset.id} asset={asset} onPress={() => picked.length < MAX_ASSETS && setPicked((rows) => [...rows, asset])} />
          ))}
        </Section>
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
