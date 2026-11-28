import { api } from "@itam/convex/api";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { RecoveryCodes } from "~/components/recovery-codes";
import { HeaderTextButton } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useMutation } from "~/lib/data";

/** Confirm a verification code to turn two-step off or get new recovery codes. */
export default function TotpCodeScreen() {
  const { action } = useLocalSearchParams<{ action: "disableTotp" | "regenerateRecoveryCodes" }>();
  const router = useRouter();
  const disable = useMutation(api.account.disableTotp);
  const regenerate = useMutation(api.account.regenerateRecoveryCodes);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = action === "disableTotp" ? "Turn off verification app" : "New recovery codes";

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const result = await (action === "disableTotp" ? disable : regenerate)({ code: code.trim() });
      if (result.status !== "ok") throw new Error(result.status === "locked" ? "Too many tries. Wait a few minutes." : "That code didn't match.");
      if (result.recoveryCodes.length) setCodes(result.recoveryCodes);
      else router.back();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Stack.Screen
        options={{
          title,
          headerRight: () =>
            codes ? (
              <HeaderTextButton label="Done" bold onPress={() => router.back()} />
            ) : (
              <HeaderTextButton label="Continue" bold disabled={busy || code.trim().length < 6} onPress={() => void submit()} />
            ),
        }}
      />
      <FormScreen>
        {codes ? (
          <RecoveryCodes codes={codes} />
        ) : (
          <Section>
            <Field placeholder="6-digit code" keyboardType="number-pad" autoComplete="one-time-code" onChangeText={setCode} autoFocus />
            <SectionFooter>
              <Note>Enter a code from your verification app.</Note>
            </SectionFooter>
          </Section>
        )}
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
