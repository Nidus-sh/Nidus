import { Redirect } from "expo-router";
import { useSession } from "~/lib/session";

/** The launch route: waits on the splash while the saved session restores, then opens the app or sign-in. */
export default function Launch() {
  const { phase, access } = useSession();
  if (phase === "restoring") return null;
  if (phase === "signedOut") return <Redirect href="/sign-in" />;
  if (access?.status === "password_change_required") return <Redirect href="/change-password-required" />;
  return <Redirect href="/(app)/(home)" />;
}
