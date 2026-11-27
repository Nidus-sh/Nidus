import { api } from "@itam/convex/api";
import { ROLE_DETAILS, ROLE_KEYS, type RoleKey } from "@itam/shared";
import { Picker, Switch } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useMutation } from "~/lib/data";

export default function AdminCreateUserSheet() {
  const { emailReady } = useLocalSearchParams<{ emailReady?: string }>();
  const canEmail = emailReady === "1";
  const router = useRouter();
  const createUser = useMutation(api.companyUsers.createUser);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<RoleKey>("viewer");
  const [useTempPassword, setUseTempPassword] = useState(!canEmail);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSave = name.trim().length > 0 && email.includes("@") && (!useTempPassword || password.length >= 8);

  return (
    <>
      <SheetHeader
        title="Add user"
        confirm="Add"
        busy={busy}
        disabled={!canSave}
        onConfirm={() =>
          void (async () => {
            setBusy(true);
            setError(null);
            try {
              await createUser({
                displayName: name.trim(),
                email: email.trim(),
                password: useTempPassword ? password : undefined,
                roleKey: role,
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
          <Field label="Name" autoComplete="name" onChangeText={setName} />
          <Field
            label="Email"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            onChangeText={setEmail}
          />
          <Picker selectedValue={role} onValueChange={(v) => setRole(String(v) as RoleKey)}>
            {ROLE_KEYS.map((key) => (
              <Picker.Item key={key} label={`Role: ${ROLE_DETAILS[key].name}`} value={key} />
            ))}
          </Picker>
        </Section>
        <Section>
          <Switch label="Set a temporary password" value={useTempPassword} onValueChange={setUseTempPassword} />
          {useTempPassword ? (
            <Field label="Temporary password" placeholder="At least 8 characters" secureTextEntry autoComplete="new-password" onChangeText={setPassword} />
          ) : null}
          <SectionFooter>
            <Note>
              {useTempPassword
                ? "They must choose a new password at first sign-in."
                : canEmail
                  ? "They get an email invite to set their password."
                  : "Email is not set up, so set a temporary password."}
            </Note>
          </SectionFooter>
        </Section>
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
