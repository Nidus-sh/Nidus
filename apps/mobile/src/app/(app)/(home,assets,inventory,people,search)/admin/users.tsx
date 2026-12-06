import { api } from "@itam/convex/api";
import { Column, ListItem, Text } from "@expo/ui";
import { Stack, useRouter } from "expo-router";
import { ErrorNote, FormScreen, Loading, Message, RouteError, Section } from "~/components/ui";
import { toolbarIcons } from "~/components/toolbar";
import { useLive } from "~/lib/data";
import { routes } from "~/lib/routes";
import { useTheme } from "~/lib/theme";

export { RouteError as ErrorBoundary };

export default function AdminUsersScreen() {
  const router = useRouter();
  const theme = useTheme();
  const list = useLive(api.companyUsers.listUsers, {});

  if (list.status === "loading") {
    return (
      <>
        <Stack.Screen options={{ title: "Users" }} />
        <Loading />
      </>
    );
  }
  if (list.status === "error") {
    return (
      <>
        <Stack.Screen options={{ title: "Users" }} />
        <Message icon="warning" title="Couldn't load users" message={list.error} />
      </>
    );
  }

  const users = list.data.users;
  return (
    <>
      <Stack.Screen options={{ title: "Users" }} />
      {list.data.passwordEnabled ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon={toolbarIcons.add()}
            accessibilityLabel="Add user"
            onPress={() => router.push({ pathname: "/admin-create-user", params: { emailReady: list.data.emailReady ? "1" : "0" } })}
          />
        </Stack.Toolbar>
      ) : null}
      <FormScreen>
        <Section>
          {users.length === 0 ? <ListItem><Text textStyle={{ color: theme.secondaryText }}>No users yet</Text></ListItem> : null}
          {users.map((user) => {
            const roleText = user.roles.map((r) => r.key.charAt(0).toUpperCase() + r.key.slice(1)).join(", ");
            return (
              <ListItem
                key={user.id}
                onPress={() => router.push(routes.user(user.id))}
                supportingText={user.email ?? undefined}
                trailing={
                  <Column alignment="end" spacing={2}>
                    {roleText ? <Text textStyle={{ fontSize: 12, color: theme.secondaryText }}>{roleText}</Text> : null}
                    {user.isOwner ? <Text textStyle={{ fontSize: 11, color: theme.tint, fontWeight: "600" }}>Owner</Text> : null}
                    {user.invitePending ? <Text textStyle={{ fontSize: 11, color: theme.warning, fontWeight: "600" }}>Invited</Text> : null}
                  </Column>
                }
              >
                <Text textStyle={{ color: theme.text }}>{user.displayName}</Text>
              </ListItem>
            );
          })}
        </Section>
        <ErrorNote message={list.data.capped ? "Showing the first 50 users." : null} />
      </FormScreen>
    </>
  );
}
