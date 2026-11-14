import { createFileRoute } from "@tanstack/react-router";
import { DocsIndexPage } from "~/components/marketing/docs";
import { apexOnly } from "~/lib/marketing-route";
import { marketingHead } from "~/lib/seo-head";

export const Route = createFileRoute("/doc/")({
  head: () => marketingHead("/doc"),
  beforeLoad: apexOnly,
  component: DocsIndexPage,
});
