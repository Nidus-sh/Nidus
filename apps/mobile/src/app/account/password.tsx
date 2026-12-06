import { Stack, useRouter } from "expo-router";
import { PasswordForm } from "~/components/password-form";

export default function ChangePasswordScreen() {
  const router = useRouter();
  return (
    <>
      <Stack.Screen options={{ title: "Change password" }} />
      <PasswordForm currentLabel="Current password" footer="Other devices stay signed in. Use Sign out other sessions to end them." onDone={() => router.back()} />
    </>
  );
}
