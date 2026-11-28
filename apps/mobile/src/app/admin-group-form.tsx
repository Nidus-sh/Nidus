import { api } from "@itam/convex/api";
import { ROLE_DETAILS, ROLE_KEYS, type RoleKey } from "@itam/shared";
import { Picker } from "@expo/ui";
import { useRouter } from "expo-router";
import { useState } from "react";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useMutation } from "~/lib/data";

export default function AdminGroupFormSheet() {
  const router = useRouter();
  const upsert = useMutation(api.authz.upsertGroupMapping);

  const [groupId, setGroupId] = useState("");
  const [label, setLabel] = useState("");
  const [role, setRole] = useState<RoleKey>("viewer");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <SheetHeader
        title="Map group"
        confirm="Save"
        busy={busy}
        disabled={groupId.trim().length < 30}
        onConfirm={() =>
          void (async () => {
            setBusy(true);
            setError(null);
            try {
              await upsert({
                entraGroupObjectId: groupId.trim(),
                roleKey: role,
                displayLabel: label.trim() || undefined,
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
          <Field
            label="Group object ID"
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setGroupId}
          />
          <Field label="Label (optional)" onChangeText={setLabel} />
          <Picker selectedValue={role} onValueChange={(v) => setRole(String(v) as RoleKey)}>
            {ROLE_KEYS.map((key) => (
              <Picker.Item key={key} label={`Role: ${ROLE_DETAILS[key].name}`} value={key} />
            ))}
          </Picker>
          <SectionFooter>
            <Note>Find the object ID in the Entra admin center under Groups.</Note>
          </SectionFooter>
        </Section>
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
