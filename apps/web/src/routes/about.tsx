import { createFileRoute } from "@tanstack/react-router";
import { AboutPage } from "~/components/marketing/kit/company";
import { apexOnly } from "~/lib/marketing-route";
import { kitHead } from "~/lib/kit-head";

export const Route = createFileRoute("/about")({
  head: () => kitHead("/about"),
  beforeLoad: apexOnly,
  component: AboutPage,
});
