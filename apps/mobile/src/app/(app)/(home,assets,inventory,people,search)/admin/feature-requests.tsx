import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Column, ListItem, Row, Text } from "@expo/ui";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { ErrorNote, FormScreen, Glyph, Loading, Message, RouteError, Section } from "~/components/ui";
import { toolbarIcons } from "~/components/toolbar";
import { errorMessage, useLive, useMutation } from "~/lib/data";
import { whole } from "~/lib/format";
import { useTheme } from "~/lib/theme";

export { RouteError as ErrorBoundary };

export default function AdminFeatureRequestsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const data = useLive(api.featureRequests.listForCompany, {});
  const upvote = useMutation(api.featureRequests.upvote);
  const removeVote = useMutation(api.featureRequests.removeVote);
  const [error, setError] = useState<string | null>(null);

  if (data.status === "loading") {
    return (
      <>
        <Stack.Screen options={{ title: "Feature requests" }} />
        <Loading />
      </>
    );
  }
  if (data.status === "error") {
    return (
      <>
        <Stack.Screen options={{ title: "Feature requests" }} />
        <Message icon="warning" title="Couldn't load feature requests" message={data.error} />
      </>
    );
  }

  async function toggleVote(requestId: Id<"featureRequests">, voted: boolean) {
    setError(null);
    try {
      if (voted) await removeVote({ requestId });
      else await upvote({ requestId });
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }

  function renderRow(req: NonNullable<typeof data.data>["ours"][number]) {
    const statusLabel = req.status.replace(/_/g, " ");
    const capStatus = statusLabel.charAt(0).toUpperCase() + statusLabel.slice(1);
    return (
      <ListItem
        key={req.id}
        onPress={() => void toggleVote(req.id, req.votedByUs)}
        trailing={
          <Row spacing={4} alignment="center">
            <Glyph name="thumbUp" size={16} color={req.votedByUs ? theme.tint : theme.secondaryText} />
            <Text textStyle={{ color: req.votedByUs ? theme.tint : theme.secondaryText, fontWeight: req.votedByUs ? "600" : "400" }}>
              {whole(req.voteCount)}
            </Text>
          </Row>
        }
        supportingText={
          <Column spacing={2}>
            <Text textStyle={{ fontSize: 13, color: theme.secondaryText }}>{capStatus}</Text>
            {req.operatorNote ? <Text textStyle={{ fontSize: 12, color: theme.secondaryText }}>{req.operatorNote}</Text> : null}
          </Column>
        }
      >
        <Text textStyle={{ color: theme.text }}>{req.title}</Text>
      </ListItem>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: "Feature requests" }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={toolbarIcons.add()}
          accessibilityLabel="New request"
          onPress={() => router.push("/admin-feature-request")}
        />
      </Stack.Toolbar>
      <FormScreen>
        <ErrorNote message={error} />
        <Section title="Yours">
          {data.data.ours.length === 0 ? (
            <ListItem>
              <Text textStyle={{ color: theme.secondaryText }}>Nothing yet</Text>
            </ListItem>
          ) : null}
          {data.data.ours.map(renderRow)}
        </Section>
        <Section title="Most wanted">
          {data.data.popular.length === 0 ? (
            <ListItem>
              <Text textStyle={{ color: theme.secondaryText }}>Nothing yet</Text>
            </ListItem>
          ) : null}
          {data.data.popular.map(renderRow)}
        </Section>
      </FormScreen>
    </>
  );
}
