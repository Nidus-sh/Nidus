import { createFileRoute } from "@tanstack/react-router";
import { FeaturesPage } from "~/components/marketing/kit/features";
import { apexOnly } from "~/lib/marketing-route";
import { kitHead } from "~/lib/kit-head";

export const Route = createFileRoute("/features/")({
  head: () => kitHead("/features"),
  beforeLoad: apexOnly,
  component: FeaturesPage,
});
