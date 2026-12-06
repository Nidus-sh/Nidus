import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Switch } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, Loading, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";

/** When this item counts as low stock: the company default, or its own number. */
export default function ReorderPointSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const stockItemId = id as Id<"stockItems">;
  const router = useRouter();
  const item = useLive(api.stock.get, { stockItemId });
  const setReorderPoint = useMutation(api.stock.setReorderPoint);
  const [useDefault, setUseDefault] = useState(true);
  const [value, setValue] = useState("3");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!item.data) return;
    setUseDefault(item.data.reorderPoint == null);
    setValue(String(Math.round(item.data.reorderPoint ?? item.data.effectiveReorderPoint)));
  }, [item.data?.id]);
  if (!item.data) return <Loading />;
  return (
    <>
      <SheetHeader
        title="Reorder point"
        confirm="Save"
        busy={busy}
        onConfirm={() =>
          void (async () => {
            setBusy(true);
            try {
              const number = Number(value);
              if (!useDefault && (!Number.isInteger(number) || number < 0)) throw new Error("Enter a whole number.");
              await setReorderPoint({ stockItemId, reorderPoint: useDefault ? null : number });
              router.back();
            } catch (caught) {
              setError(errorMessage(caught));
            } finally {
              setBusy(false);
            }
          })()
        }
      />
      <FormScreen key={item.data.id}>
        <Section>
          <Switch label="Use company default" value={useDefault} onValueChange={setUseDefault} />
          {!useDefault ? <Field label={`Alert at (${item.data.unit})`} defaultValue={value} keyboardType="number-pad" onChangeText={setValue} /> : null}
          <SectionFooter>
            <Note>An alert goes out when on-hand drops to this number or below.</Note>
          </SectionFooter>
        </Section>
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
