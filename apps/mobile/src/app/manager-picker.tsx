import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { SheetHeader } from "~/components/sheet";
import { ActionRow, Field, FormScreen, NavRow, Section } from "~/components/ui";
import { useLive, useMutation, useRun } from "~/lib/data";

/** Choose someone's manager from the directory (or none). */
export default function ManagerPickerSheet() {
  const { personId } = useLocalSearchParams<{ personId: string }>();
  const router = useRouter();
  const edit = useMutation(api.directory.editPerson);
  const { run } = useRun();
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(term.trim()), 250);
    return () => clearTimeout(timer);
  }, [term]);
  const results = useLive(api.directory.searchPeople, { search: debounced });
  const choose = (managerEntraId: string) =>
    void run(async () => {
      await edit({ personId: personId as Id<"directoryPeople">, field: "managerEntraId" as never, value: managerEntraId });
      router.back();
    });
  return (
    <>
      <SheetHeader title="Manager" />
      <FormScreen>
        <Section>
          <Field placeholder="Name" onChangeText={setTerm} autoFocus />
          <ActionRow label="No manager" onPress={() => choose("")} />
          {(results.data ?? []).map((person) => (
            <NavRow key={person.id} icon="person" title={person.displayName} onPress={() => choose(person.id)} />
          ))}
        </Section>
      </FormScreen>
    </>
  );
}
