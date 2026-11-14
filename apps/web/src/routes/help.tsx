import { createFileRoute } from "@tanstack/react-router";
import { HelpPage, helpFaq } from "~/components/marketing/legal-pages";
import { faqJsonLd } from "~/components/marketing/sections";
import { apexOnly } from "~/lib/marketing-route";
import { marketingHead } from "~/lib/seo-head";

export const Route = createFileRoute("/help")({
  head: () => marketingHead("/help", [faqJsonLd(helpFaq)]),
  beforeLoad: apexOnly,
  component: HelpPage,
});
