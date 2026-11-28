import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { CATEGORY_KIND_LABELS, CATEGORY_KINDS, type CategoryKind } from "@itam/shared";
import { Picker } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, Loading, Section } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";

export default function CategoryFormSheet() {
  const params = useLocalSearchParams<{ id?: string }>();
  const existing = useLive(api.categories.get, params.id ? { categoryId: params.id as Id<"categories"> } : "skip");
  if (params.id && !existing.data) return <Loading />;
  return <CategoryForm existing={existing.data ?? null} />;
}

function CategoryForm({ existing }: { existing: { id: Id<"categories">; name: string; kind: string; description?: string | null } | null }) {
  const router = useRouter();
  const create = useMutation(api.categories.create);
  const update = useMutation(api.categories.update);
  const [name, setName] = useState(existing?.name ?? "");
  const [kind, setKind] = useState<CategoryKind>((existing?.kind as CategoryKind) ?? "asset");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <SheetHeader
        title={existing ? "Edit category" : "New category"}
        confirm="Save"
        busy={busy}
        disabled={name.trim().length < 2}
        onConfirm={() =>
          void (async () => {
            setBusy(true);
            try {
              const fields = { name: name.trim(), kind, description: description.trim() || undefined };
              if (existing) await update({ categoryId: existing.id, ...fields });
              else await create(fields);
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
          <Field placeholder="Name" defaultValue={name} onChangeText={setName} />
          <Picker selectedValue={kind} onValueChange={(value) => setKind(value as CategoryKind)}>
            {CATEGORY_KINDS.map((value) => (
              <Picker.Item key={value} label={`Holds: ${CATEGORY_KIND_LABELS[value]}`} value={value} />
            ))}
          </Picker>
          <Field placeholder="Description" defaultValue={description} multiline onChangeText={setDescription} />
        </Section>
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
