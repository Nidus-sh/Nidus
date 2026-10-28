import { createFileRoute, redirect } from "@tanstack/react-router";
import { sanitizeReturnPath } from "@itam/shared";
import { AccessGate } from "~/components/access-gate";
import { Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_app")({
  beforeLoad: ({ context, location }) => {
    if (!context.isAuthenticated) {
      throw redirect({
        to: "/sign-in",
        search: { company: "", redirect: sanitizeReturnPath(location.href) },
      });
    }
  },
  component: () => (
    <AccessGate>
      <Outlet />
    </AccessGate>
  ),
});
