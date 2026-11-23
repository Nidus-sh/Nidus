import { createFileRoute } from "@tanstack/react-router";
import { ReportsAlertsPage, reportsAlertsFaq } from "~/components/marketing/kit/features";
import { faqJsonLd } from "~/components/marketing/sections";
import { apexOnly } from "~/lib/marketing-route";
import { kitHead } from "~/lib/kit-head";

export const Route = createFileRoute("/features/reports-alerts")({
  head: () => kitHead("/features/reports-alerts", [faqJsonLd(reportsAlertsFaq)]),
  beforeLoad: apexOnly,
  component: ReportsAlertsPage,
});
