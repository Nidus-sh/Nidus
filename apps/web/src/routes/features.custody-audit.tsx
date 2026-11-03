import { createFileRoute } from "@tanstack/react-router";
import { CustodyAuditPage, custodyAuditFaq } from "~/components/marketing/feature-pages";
import { faqJsonLd } from "~/components/marketing/sections";
import { apexOnly } from "~/lib/marketing-route";
import { marketingHead } from "~/lib/seo-head";

export const Route = createFileRoute("/features/custody-audit")({
  head: () => marketingHead("/features/custody-audit", [faqJsonLd(custodyAuditFaq)]),
  beforeLoad: apexOnly,
  component: CustodyAuditPage,
});
