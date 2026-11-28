import { api } from "@itam/convex/api";
import { Column, ListItem, Text } from "@expo/ui";
import { Stack } from "expo-router";
import { FormScreen, Loading, Message, RouteError, Section } from "~/components/ui";
import { useLive } from "~/lib/data";
import { formatDateTime } from "~/lib/format";
import { useTheme } from "~/lib/theme";

export { RouteError as ErrorBoundary };

export default function AdminAuditScreen() {
  const theme = useTheme();
  const audit = useLive(api.reporting.listAudit, {});

  if (audit.status === "loading") {
    return (
      <>
        <Stack.Screen options={{ title: "Audit log" }} />
        <Loading />
      </>
    );
  }
  if (audit.status === "error") {
    return (
      <>
        <Stack.Screen options={{ title: "Audit log" }} />
        <Message icon="warning" title="Couldn't load audit log" message={audit.error} />
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: "Audit log" }} />
      <FormScreen>
        <Section>
          {audit.data.events.length === 0 ? (
            <ListItem>
              <Text textStyle={{ color: theme.secondaryText }}>No audit events yet</Text>
            </ListItem>
          ) : null}
          {audit.data.events.map((event) => (
            <ListItem
              key={event.id}
              trailing={<Text textStyle={{ fontSize: 12, color: theme.secondaryText }}>{formatDateTime(event.createdAt)}</Text>}
              supportingText={
                <Column spacing={2}>
                  <Text textStyle={{ fontSize: 13, color: theme.secondaryText }}>{`${event.actorName} · ${event.entityTable}`}</Text>
                  {event.detail ? (
                    <Text textStyle={{ fontSize: 11, color: theme.tertiaryText }} numberOfLines={3}>
                      {event.detail}
                    </Text>
                  ) : null}
                </Column>
              }
            >
              <Text textStyle={{ color: theme.text, fontWeight: "500" }}>{event.action}</Text>
            </ListItem>
          ))}
        </Section>
      </FormScreen>
    </>
  );
}
