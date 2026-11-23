import { createFileRoute } from "@tanstack/react-router";
import { TermsPage } from "~/components/marketing/legal-pages";
import { apexOnly } from "~/lib/marketing-route";
import { kitHead } from "~/lib/kit-head";

export const Route = createFileRoute("/terms")({
  head: () => kitHead("/terms"),
  beforeLoad: apexOnly,
  component: TermsPage,
});
