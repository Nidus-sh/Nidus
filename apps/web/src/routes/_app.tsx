import { createFileRoute, redirect } from "@tanstack/react-router";
import { AccessGate } from "~/components/access-gate";
import { Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_app")({
  beforeLoad: ({ context }) => {
    if (!context.isAuthenticated) {
      throw redirect({ to: "/sign-in", search: { company: "" } });
    }
  },
  component: () => (
    <AccessGate>
      <Outlet />
    </AccessGate>
  ),
});
