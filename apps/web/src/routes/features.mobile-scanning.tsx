import { createFileRoute } from "@tanstack/react-router";
import { MobileScanningPage, mobileScanningFaq } from "~/components/marketing/feature-pages";
import { faqJsonLd } from "~/components/marketing/sections";
import { apexOnly } from "~/lib/marketing-route";
import { marketingHead } from "~/lib/seo-head";

export const Route = createFileRoute("/features/mobile-scanning")({
  head: () => marketingHead("/features/mobile-scanning", [faqJsonLd(mobileScanningFaq)]),
  beforeLoad: apexOnly,
  component: MobileScanningPage,
});
