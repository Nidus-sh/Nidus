import { createFileRoute } from "@tanstack/react-router";
import { ReportsAlertsPage, reportsAlertsFaq } from "~/components/marketing/feature-pages";
import { faqJsonLd } from "~/components/marketing/sections";
import { apexOnly } from "~/lib/marketing-route";
import { marketingHead } from "~/lib/seo-head";

export const Route = createFileRoute("/features/reports-alerts")({
  head: () => marketingHead("/features/reports-alerts", [faqJsonLd(reportsAlertsFaq)]),
  beforeLoad: apexOnly,
  component: ReportsAlertsPage,
});
