import { createFileRoute } from "@tanstack/react-router";
import { UnsubscribePage } from "~/components/email-link-pages";

export const Route = createFileRoute("/unsubscribe")({
  validateSearch: (search: Record<string, unknown>): { token?: string } =>
    typeof search.token === "string" ? { token: search.token } : {},
  head: () => ({
    meta: [
      { title: "Email preferences · Nidus" },
      { name: "robots", content: "noindex" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: Page,
});

function Page() {
  const { token } = Route.useSearch();
  return <UnsubscribePage token={token ?? ""} />;
}
