import { createFileRoute } from "@tanstack/react-router";
import { MobileScanningPage, mobileScanningFaq } from "~/components/marketing/kit/features";
import { faqJsonLd } from "~/components/marketing/sections";
import { apexOnly } from "~/lib/marketing-route";
import { kitHead } from "~/lib/kit-head";

export const Route = createFileRoute("/features/mobile-scanning")({
  head: () => kitHead("/features/mobile-scanning", [faqJsonLd(mobileScanningFaq)]),
  beforeLoad: apexOnly,
  component: MobileScanningPage,
});
