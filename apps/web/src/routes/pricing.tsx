import { createFileRoute } from "@tanstack/react-router";
import { PricingPage, pricingFaq } from "~/components/marketing/kit/company";
import { faqJsonLd } from "~/components/marketing/sections";
import { apexOnly } from "~/lib/marketing-route";
import { kitHead } from "~/lib/kit-head";

export const Route = createFileRoute("/pricing")({
  head: () => kitHead("/pricing", [faqJsonLd(pricingFaq)]),
  beforeLoad: apexOnly,
  component: PricingPage,
});
