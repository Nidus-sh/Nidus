import { createFileRoute } from "@tanstack/react-router";
import { VerifyEmailPage } from "~/components/email-link-pages";

export const Route = createFileRoute("/verify-email")({
  validateSearch: (search: Record<string, unknown>): { token?: string } =>
    typeof search.token === "string" ? { token: search.token } : {},
  head: () => ({
    meta: [
      { title: "Confirm your email · Nidus" },
      { name: "robots", content: "noindex" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: Page,
});

function Page() {
  const { token } = Route.useSearch();
  return <VerifyEmailPage token={token ?? ""} />;
}
