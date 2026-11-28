import { useLocalSearchParams } from "expo-router";
import { PersonDetail } from "~/components/person-detail";

export { RouteError as ErrorBoundary } from "~/components/ui";

/** A directory person (synced from Entra), who may or may not have a Nidus sign-in. */
export default function DirectoryPersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PersonDetail subject={{ kind: "directory", personId: id }} personId={id} />;
}
