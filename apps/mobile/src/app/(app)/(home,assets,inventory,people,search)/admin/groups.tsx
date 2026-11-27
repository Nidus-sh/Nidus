import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Column, ListItem, Text } from "@expo/ui";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";
import { ErrorNote, FormScreen, Loading, Message, Note, RouteError, Section, SectionFooter } from "~/components/ui";
import { toolbarIcons } from "~/components/toolbar";
import { errorMessage, useLive, useMutation } from "~/lib/data";
import { useTheme } from "~/lib/theme";

export { RouteError as ErrorBoundary };

export default function AdminGroupsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const mappings = useLive(api.authz.listGroupMappings, {});
  const catalog = useLive(api.authz.listRoleCatalog, {});
  const remove = useMutation(api.authz.removeGroupMapping);
  const [expandedRole, setExpandedRole] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (mappings.status === "loading" || catalog.status === "loading") {
    return (
      <>
        <Stack.Screen options={{ title: "Entra groups" }} />
        <Loading />
      </>
    );
  }
  if (mappings.status === "error") {
    return (
      <>
        <Stack.Screen options={{ title: "Entra groups" }} />
        <Message icon="warning" title="Couldn't load Entra groups" message={mappings.error} />
      </>
    );
  }

  function confirmRemove(id: Id<"entraGroupRoleMappings">, label: string) {
    Alert.alert("Remove group mapping?", label, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () =>
          void remove({ mappingId: id }).catch((caught: unknown) => setError(errorMessage(caught))),
      },
    ]);
  }

  const rows = mappings.data.mappings;
  const roles = catalog.data ?? [];

  return (
    <>
      <Stack.Screen options={{ title: "Entra groups" }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={toolbarIcons.add()}
          accessibilityLabel="Map group"
          onPress={() => router.push("/admin-group-form")}
        />
      </Stack.Toolbar>
      <FormScreen>
        <ErrorNote message={error} />
        <Section>
          {rows.length === 0 ? (
            <ListItem>
              <Text textStyle={{ color: theme.secondaryText }}>No groups mapped</Text>
            </ListItem>
          ) : null}
          {rows.map((mapping) => (
            <ListItem
              key={mapping.id}
              onPress={() => confirmRemove(mapping.id, mapping.displayLabel ?? mapping.entraGroupObjectId)}
              trailing={<Text textStyle={{ color: theme.secondaryText }}>{mapping.roleName}</Text>}
              supportingText={mapping.entraGroupObjectId}
            >
              <Text textStyle={{ color: theme.text }}>{mapping.displayLabel ?? "Group"}</Text>
            </ListItem>
          ))}
          <SectionFooter>
            <Note>Members of a mapped Entra group get that role when they sign in or when access refreshes. Tap a mapping to remove it.</Note>
          </SectionFooter>
        </Section>

        <Section title="Roles">
          {roles.map((info) => {
            const open = expandedRole === info.key;
            return (
              <ListItem
                key={info.key}
                onPress={() => setExpandedRole(open ? null : info.key)}
                supportingText={
                  open ? (
                    <Column spacing={4}>
                      <Text textStyle={{ color: theme.secondaryText, fontSize: 13 }}>{info.description}</Text>
                      <Text textStyle={{ color: theme.tertiaryText, fontSize: 11 }}>{info.permissions.join(", ")}</Text>
                    </Column>
                  ) : undefined
                }
              >
                <Text textStyle={{ color: theme.text }}>{info.name}</Text>
              </ListItem>
            );
          })}
        </Section>
      </FormScreen>
    </>
  );
}
