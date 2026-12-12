import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  beforeLoad: ({ context }) => {
    if (context.hostResolution.kind === "platform") {
      throw redirect({ to: "/platform" });
    }
    if (context.isAuthenticated) {
      throw redirect({ to: "/dashboard" });
    }
    if (context.hostResolution.kind === "company") {
      throw redirect({ to: "/sign-in", search: { company: context.hostResolution.slug } });
    }
    throw redirect({ to: "/sign-in" });
  },
  component: () => null,
});
