import { createFileRoute } from "@tanstack/react-router";
import { SecurityPage, securityFaq } from "~/components/marketing/kit/company";
import { faqJsonLd } from "~/components/marketing/sections";
import { apexOnly } from "~/lib/marketing-route";
import { kitHead } from "~/lib/kit-head";

export const Route = createFileRoute("/security")({
  head: () => kitHead("/security", [faqJsonLd(securityFaq)]),
  beforeLoad: apexOnly,
  component: SecurityPage,
});
