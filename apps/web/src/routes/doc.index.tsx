import { createFileRoute } from "@tanstack/react-router";
import { DocsIndexPage } from "~/components/marketing/docs";
import { apexOnly } from "~/lib/marketing-route";
import { kitHead } from "~/lib/kit-head";

export const Route = createFileRoute("/doc/")({
  head: () => kitHead("/doc"),
  beforeLoad: apexOnly,
  component: DocsIndexPage,
});
