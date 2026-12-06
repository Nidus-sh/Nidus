import { createFileRoute } from "@tanstack/react-router";
import { AssetInventoryPage, assetInventoryFaq } from "~/components/marketing/kit/features";
import { faqJsonLd } from "~/components/marketing/sections";
import { apexOnly } from "~/lib/marketing-route";
import { kitHead } from "~/lib/kit-head";

export const Route = createFileRoute("/features/asset-inventory")({
  head: () => kitHead("/features/asset-inventory", [faqJsonLd(assetInventoryFaq)]),
  beforeLoad: apexOnly,
  component: AssetInventoryPage,
});
