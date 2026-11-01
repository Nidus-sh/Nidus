import { Link } from "@tanstack/react-router";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";

export function SsoAddonNotice() {
  return (
    <Alert>
      <AlertTitle>Microsoft Entra single sign-on is not enabled</AlertTitle>
      <AlertDescription className="flex flex-col gap-3">
        <span>
          Microsoft Entra single sign-on is an add-on this company hasn&apos;t enabled. Roles are
          managed on the Users page.
        </span>
        <Link to="/admin/users" className="w-fit font-medium underline underline-offset-4">
          Go to Users
        </Link>
      </AlertDescription>
    </Alert>
  );
}
