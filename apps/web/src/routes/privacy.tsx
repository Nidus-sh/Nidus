import { createFileRoute } from "@tanstack/react-router";
import { PrivacyPage } from "~/components/marketing/legal-pages";
import { apexOnly } from "~/lib/marketing-route";
import { marketingHead } from "~/lib/seo-head";

export const Route = createFileRoute("/privacy")({
  head: () => marketingHead("/privacy"),
  beforeLoad: apexOnly,
  component: PrivacyPage,
});
