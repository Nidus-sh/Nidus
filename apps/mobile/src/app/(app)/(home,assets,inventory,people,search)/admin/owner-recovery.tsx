import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";
import { ActionRow, ErrorNote, Field, FormScreen, InfoRow, Loading, Message, NavRow, Note, RouteError, Section, SectionFooter } from "~/components/ui";
import * as Auth from "~/lib/auth";
import { errorMessage, useLive, useMutation } from "~/lib/data";
import { useSession } from "~/lib/session";

export { RouteError as ErrorBoundary };

export default function AdminOwnerRecoveryScreen() {
  const router = useRouter();
  const { backend, sessionToken, access } = useSession();
  const status = useLive(api.ownerRecovery.getStatus, {});
  const claim = useMutation(api.ownerRecovery.claim);
  const transfer = useMutation(api.ownerRecovery.transfer);
  const disable = useMutation(api.ownerRecovery.disable);

  const [password, setPassword] = useState("");
  const [formKey, setFormKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(ok: string, fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(ok);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  if (status.status === "loading") {
    return (
      <>
        <Stack.Screen options={{ title: "Owner recovery" }} />
        <Loading />
      </>
    );
  }
  if (status.status === "error") {
    return (
      <>
        <Stack.Screen options={{ title: "Owner recovery" }} />
        <Message icon="warning" title="Couldn't load owner recovery" message={status.error} />
      </>
    );
  }

  const data = status.data;
  const slug = access?.company?.slug ?? data.slug;

  function confirmTransfer(userId: Id<"users">, name: string) {
    Alert.alert(`Make ${name} the owner?`, "They will control owner recovery and can transfer ownership again.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Transfer",
        style: "destructive",
        onPress: () => void act(`Ownership transferred to ${name}.`, () => transfer({ userId })),
      },
    ]);
  }

  return (
    <>
      <Stack.Screen options={{ title: "Owner recovery" }} />
      <FormScreen>
        {notice ? (
          <Section>
            <SectionFooter>
              <Note>{notice}</Note>
            </SectionFooter>
          </Section>
        ) : null}
        <ErrorNote message={error} />

        <Section>
          <InfoRow label="Owner" value={data.owner?.displayName ?? "No owner"} />
          <InfoRow label="Recovery" value={data.recovery.ready ? "Enrolled" : "Not enrolled"} />
          {data.canClaim ? (
            <ActionRow
              label="Become the owner"
              disabled={busy}
              onPress={() => void act("You are now the company owner.", () => claim({}))}
            />
          ) : null}
          <SectionFooter>
            <Note>Owner recovery lets the owner sign in with a separate password and verification app if Microsoft sign-in breaks.</Note>
          </SectionFooter>
        </Section>

        {data.isOwner ? (
          <>
            <Section title="Recovery sign-in">
              <Field
                key={`pw-${formKey}`}
                placeholder={data.recovery.passwordSet ? "New recovery password (12+ chars)" : "Recovery password (12+ chars)"}
                secureTextEntry
                autoComplete="new-password"
                onChangeText={setPassword}
              />
              <ActionRow
                label={data.recovery.passwordSet ? "Update password" : "Save password"}
                disabled={busy || password.length < 12 || !sessionToken}
                onPress={() =>
                  void act(data.recovery.passwordSet ? "Password updated." : "Password saved.", async () => {
                    if (!sessionToken) throw new Error("Sign in again.");
                    await Auth.authPost(backend, "owner-recovery/password", sessionToken, { password }, slug);
                    setPassword("");
                    setFormKey((k) => k + 1);
                  })
                }
              />
              {data.recovery.passwordSet && !data.recovery.totpEnrolled ? (
                <ActionRow
                  label="Set up verification app"
                  disabled={busy}
                  onPress={() => router.push("/admin-owner-totp")}
                />
              ) : null}
              {data.recovery.email ? (
                <SectionFooter>
                  <Note>{`Recovery email: ${data.recovery.email}.`}</Note>
                </SectionFooter>
              ) : null}
            </Section>

            {data.transferCandidates.length > 0 ? (
              <Section title="Transfer ownership">
                {data.transferCandidates.map((person) => (
                  <NavRow
                    key={person.id}
                    icon="person"
                    title={person.displayName}
                    subtitle={person.email ?? undefined}
                    onPress={() => confirmTransfer(person.id, person.displayName)}
                  />
                ))}
              </Section>
            ) : null}

            {data.recovery.passwordSet || data.recovery.totpEnrolled ? (
              <Section>
                <ActionRow
                  label="Disable owner recovery"
                  destructive
                  disabled={busy}
                  onPress={() => void act("Owner recovery disabled.", () => disable({}))}
                />
              </Section>
            ) : null}
          </>
        ) : null}
      </FormScreen>
    </>
  );
}
