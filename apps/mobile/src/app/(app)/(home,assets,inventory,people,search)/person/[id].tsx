import { useLocalSearchParams } from "expo-router";
import { PersonDetail } from "~/components/person-detail";

export { RouteError as ErrorBoundary } from "~/components/ui";

/** A person with a Nidus sign-in. `personId` links their directory record when there is one. */
export default function AccountPersonScreen() {
  const { id, personId } = useLocalSearchParams<{ id: string; personId?: string }>();
  return <PersonDetail subject={{ kind: "account", userId: id }} personId={personId || null} />;
}
