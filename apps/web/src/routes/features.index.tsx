import { createFileRoute } from "@tanstack/react-router";
import { FeaturesPage } from "~/components/marketing/feature-pages";
import { apexOnly } from "~/lib/marketing-route";
import { marketingHead } from "~/lib/seo-head";

export const Route = createFileRoute("/features/")({
  head: () => marketingHead("/features"),
  beforeLoad: apexOnly,
  component: FeaturesPage,
});
