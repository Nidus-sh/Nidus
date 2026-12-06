import { api } from "@itam/convex/api";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, Section } from "~/components/ui";
import { errorMessage, useMutation } from "~/lib/data";

export default function AdminFeatureRequestSheet() {
  const router = useRouter();
  const submit = useMutation(api.featureRequests.submit);

  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <SheetHeader
        title="New request"
        confirm="Send"
        busy={busy}
        disabled={title.trim().length < 4}
        onConfirm={() =>
          void (async () => {
            setBusy(true);
            setError(null);
            try {
              const res = await submit({
                title: title.trim(),
                description: details.trim() || undefined,
              });
              const msg =
                res.outcome === "created"
                  ? "Feature request sent."
                  : res.outcome === "upvoted"
                    ? `Upvoted "${res.title}".`
                    : `You already voted for "${res.title}".`;
              Alert.alert("Feature request", msg);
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
          <Field placeholder="What would help?" onChangeText={setTitle} />
          <Field placeholder="Details (optional)" multiline numberOfLines={4} onChangeText={setDetails} />
        </Section>
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
