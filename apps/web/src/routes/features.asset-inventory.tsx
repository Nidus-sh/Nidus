import { createFileRoute } from "@tanstack/react-router";
import { AssetInventoryPage, assetInventoryFaq } from "~/components/marketing/feature-pages";
import { faqJsonLd } from "~/components/marketing/sections";
import { apexOnly } from "~/lib/marketing-route";
import { marketingHead } from "~/lib/seo-head";

export const Route = createFileRoute("/features/asset-inventory")({
  head: () => marketingHead("/features/asset-inventory", [faqJsonLd(assetInventoryFaq)]),
  beforeLoad: apexOnly,
  component: AssetInventoryPage,
});
