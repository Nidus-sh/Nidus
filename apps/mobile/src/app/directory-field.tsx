import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useMutation } from "~/lib/data";

/** Change one directory field in Nidus. Sync keeps the edit until it is reset. */
export default function DirectoryFieldSheet() {
  const params = useLocalSearchParams<{ personId: string; field: string; label: string; value?: string }>();
  const router = useRouter();
  const edit = useMutation(api.directory.editPerson);
  const [value, setValue] = useState(params.value ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <SheetHeader
        title={params.label}
        confirm="Save"
        busy={busy}
        onConfirm={() =>
          void (async () => {
            setBusy(true);
            try {
              await edit({ personId: params.personId as Id<"directoryPeople">, field: params.field as never, value });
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
          <Field placeholder={params.label} defaultValue={params.value ?? ""} onChangeText={setValue} autoFocus />
          <SectionFooter>
            <Note>Saved in Nidus. Directory sync won't overwrite it until you reset it.</Note>
          </SectionFooter>
        </Section>
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
