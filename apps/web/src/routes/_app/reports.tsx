import { createFileRoute } from "@tanstack/react-router";
import { ChartColumn } from "lucide-react";
import { SectionPlaceholder } from "~/components/section-placeholder";

export const Route = createFileRoute("/_app/reports")({
  component: () => (
    <SectionPlaceholder
      icon={ChartColumn}
      title="Reports are not built yet"
      body="Saved filters, Excel and PDF exports, and financial forecasting wait until the reporting milestone. This page only confirms you can open it."
    />
  ),
});
