import { createFileRoute } from "@tanstack/react-router";
import { ContactPage } from "~/components/marketing/kit/company";
import { apexOnly } from "~/lib/marketing-route";
import { kitHead } from "~/lib/kit-head";

export const Route = createFileRoute("/contact")({
  head: () => kitHead("/contact"),
  beforeLoad: apexOnly,
  component: ContactPage,
});
