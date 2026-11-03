import { createFileRoute } from "@tanstack/react-router";
import { SecurityPage, securityFaq } from "~/components/marketing/company-pages";
import { faqJsonLd } from "~/components/marketing/sections";
import { apexOnly } from "~/lib/marketing-route";
import { marketingHead } from "~/lib/seo-head";

export const Route = createFileRoute("/security")({
  head: () => marketingHead("/security", [faqJsonLd(securityFaq)]),
  beforeLoad: apexOnly,
  component: SecurityPage,
});
