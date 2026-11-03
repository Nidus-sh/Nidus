import { createFileRoute } from "@tanstack/react-router";
import { AboutPage } from "~/components/marketing/company-pages";
import { apexOnly } from "~/lib/marketing-route";
import { marketingHead } from "~/lib/seo-head";

export const Route = createFileRoute("/about")({
  head: () => marketingHead("/about"),
  beforeLoad: apexOnly,
  component: AboutPage,
});
