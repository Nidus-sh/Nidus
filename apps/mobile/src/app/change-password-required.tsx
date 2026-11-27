import { Stack } from "expo-router";
import { PasswordForm } from "~/components/password-form";

/** A temporary password from an administrator must be replaced before anything else. */
export default function ChangePasswordRequiredScreen() {
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: "Choose a new password" }} />
      <PasswordForm
        currentLabel="Temporary password"
        footer="Your administrator set a temporary password. Choose a new one to continue."
        offerSignOut
      />
    </>
  );
}
