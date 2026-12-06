import { createFileRoute } from "@tanstack/react-router";
import { CustodyAuditPage, custodyAuditFaq } from "~/components/marketing/kit/features";
import { faqJsonLd } from "~/components/marketing/sections";
import { apexOnly } from "~/lib/marketing-route";
import { kitHead } from "~/lib/kit-head";

export const Route = createFileRoute("/features/custody-audit")({
  head: () => kitHead("/features/custody-audit", [faqJsonLd(custodyAuditFaq)]),
  beforeLoad: apexOnly,
  component: CustodyAuditPage,
});
