import { createFileRoute } from "@tanstack/react-router";
import { ContactPage } from "~/components/marketing/company-pages";
import { apexOnly } from "~/lib/marketing-route";
import { marketingHead } from "~/lib/seo-head";

export const Route = createFileRoute("/contact")({
  head: () => marketingHead("/contact"),
  beforeLoad: apexOnly,
  component: ContactPage,
});
