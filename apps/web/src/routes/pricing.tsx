import { createFileRoute } from "@tanstack/react-router";
import { PricingPage, pricingFaq } from "~/components/marketing/company-pages";
import { faqJsonLd } from "~/components/marketing/sections";
import { apexOnly } from "~/lib/marketing-route";
import { marketingHead } from "~/lib/seo-head";

export const Route = createFileRoute("/pricing")({
  head: () => marketingHead("/pricing", [faqJsonLd(pricingFaq)]),
  beforeLoad: apexOnly,
  component: PricingPage,
});
