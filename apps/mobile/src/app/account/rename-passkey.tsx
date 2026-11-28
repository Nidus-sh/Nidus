import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { HeaderTextButton } from "~/components/sheet";
import { Field, FormScreen, Section } from "~/components/ui";
import { useMutation, useRun } from "~/lib/data";

export default function RenamePasskeyScreen() {
  const { id, nickname } = useLocalSearchParams<{ id: string; nickname: string }>();
  const router = useRouter();
  const rename = useMutation(api.account.renamePasskey);
  const { busy, run } = useRun();
  const [name, setName] = useState(nickname ?? "");
  return (
    <>
      <Stack.Screen
        options={{
          title: "Rename passkey",
          headerRight: () => (
            <HeaderTextButton
              label="Save"
              bold
              disabled={busy || !name.trim()}
              onPress={() =>
                void run(async () => {
                  await rename({ passkeyId: id as Id<"companyPasskeys">, nickname: name.trim() });
                  router.back();
                })
              }
            />
          ),
        }}
      />
      <FormScreen>
        <Section>
          <Field placeholder="Name" defaultValue={nickname ?? ""} onChangeText={setName} autoFocus />
        </Section>
      </FormScreen>
    </>
  );
}
