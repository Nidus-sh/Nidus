import { createFileRoute } from "@tanstack/react-router";
import { HelpPage, helpFaq } from "~/components/marketing/legal-pages";
import { faqJsonLd } from "~/components/marketing/sections";
import { apexOnly } from "~/lib/marketing-route";
import { kitHead } from "~/lib/kit-head";

export const Route = createFileRoute("/help")({
  head: () => kitHead("/help", [faqJsonLd(helpFaq)]),
  beforeLoad: apexOnly,
  component: HelpPage,
});
