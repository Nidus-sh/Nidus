import { createFileRoute } from "@tanstack/react-router";
import { SetPasswordFromLinkPage } from "~/components/email-link-pages";

export const Route = createFileRoute("/platform/reset-password")({
  validateSearch: (search: Record<string, unknown>): { token?: string } =>
    typeof search.token === "string" ? { token: search.token } : {},
  head: () => ({
    meta: [
      { title: "Choose a new password · Nidus" },
      { name: "robots", content: "noindex" },
      // The token is in the URL: never send it to another site.
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: Page,
});

function Page() {
  const { token } = Route.useSearch();
  return <SetPasswordFromLinkPage audience="operator" mode="reset" token={token ?? ""} />;
}
