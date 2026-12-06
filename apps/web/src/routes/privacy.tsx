import { createFileRoute } from "@tanstack/react-router";
import { PrivacyPage } from "~/components/marketing/legal-pages";
import { apexOnly } from "~/lib/marketing-route";
import { kitHead } from "~/lib/kit-head";

export const Route = createFileRoute("/privacy")({
  head: () => kitHead("/privacy"),
  beforeLoad: apexOnly,
  component: PrivacyPage,
});
