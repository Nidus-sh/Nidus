import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { FIELD_TYPE_LABELS, FIELD_TYPES, type FieldType } from "@itam/shared";
import { Picker, Switch } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useMutation } from "~/lib/data";

const keyFrom = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** A new category field. Its key is the CSV import column and can't change later. */
export default function FieldFormSheet() {
  const { categoryId } = useLocalSearchParams<{ categoryId: string }>();
  const router = useRouter();
  const createField = useMutation(api.categories.createField);
  const [label, setLabel] = useState("");
  const [key, setKey] = useState("");
  const [type, setType] = useState<FieldType>("text");
  const [required, setRequired] = useState(false);
  const [options, setOptions] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const derived = keyFrom(key.trim() || label);
  return (
    <>
      <SheetHeader
        title="New field"
        confirm="Save"
        busy={busy}
        disabled={!label.trim() || derived.length < 2}
        onConfirm={() =>
          void (async () => {
            setBusy(true);
            try {
              const choices = options.split("\n").map((line) => line.trim()).filter(Boolean);
              await createField({
                categoryId: categoryId as Id<"categories">,
                key: derived,
                label: label.trim(),
                fieldType: type,
                required,
                allowedValues: type === "select" ? choices : undefined,
              });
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
          <Field placeholder="Label" onChangeText={setLabel} />
          <Field placeholder={derived || "key"} autoCapitalize="none" autoCorrect={false} onChangeText={setKey} />
          <Picker selectedValue={type} onValueChange={(value) => setType(value as FieldType)}>
            {FIELD_TYPES.map((value) => (
              <Picker.Item key={value} label={`Type: ${FIELD_TYPE_LABELS[value]}`} value={value} />
            ))}
          </Picker>
          <Switch label="Required" value={required} onValueChange={setRequired} />
          <SectionFooter>
            <Note>The key is the CSV import column and cannot change later.</Note>
          </SectionFooter>
        </Section>
        {type === "select" ? (
          <Section title="Choices">
            <Field placeholder="One per line" multiline numberOfLines={5} onChangeText={setOptions} />
          </Section>
        ) : null}
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
