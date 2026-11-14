import { createFileRoute } from "@tanstack/react-router";
import { TermsPage } from "~/components/marketing/legal-pages";
import { apexOnly } from "~/lib/marketing-route";
import { marketingHead } from "~/lib/seo-head";

export const Route = createFileRoute("/terms")({
  head: () => marketingHead("/terms"),
  beforeLoad: apexOnly,
  component: TermsPage,
});
