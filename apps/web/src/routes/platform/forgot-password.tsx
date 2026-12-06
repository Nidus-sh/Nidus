import { createFileRoute } from "@tanstack/react-router";
import { ForgotPasswordPage } from "~/components/email-link-pages";

export const Route = createFileRoute("/platform/forgot-password")({
  head: () => ({
    meta: [
      { title: "Reset operator password · Nidus" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => <ForgotPasswordPage audience="operator" />,
});
