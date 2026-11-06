import { createFileRoute } from "@tanstack/react-router";
import { ForgotPasswordPage } from "~/components/email-link-pages";
import { initialSignInCompany } from "~/lib/sign-in-company";

export const Route = createFileRoute("/forgot-password")({
  validateSearch: (search: Record<string, unknown>): { company?: string } =>
    typeof search.company === "string" && search.company.trim() ? { company: search.company.trim() } : {},
  beforeLoad: ({ context, search }) => ({ initialCompany: initialSignInCompany(search.company, context.hostResolution) }),
  head: () => ({
    meta: [
      { title: "Reset your password · Nidus" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  const { initialCompany } = Route.useRouteContext();
  return <ForgotPasswordPage audience="company" initialCompany={initialCompany || undefined} />;
}
