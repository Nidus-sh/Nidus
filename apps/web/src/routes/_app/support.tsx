import { createFileRoute } from "@tanstack/react-router";
import { LifeBuoy } from "lucide-react";
import { SectionPlaceholder } from "~/components/section-placeholder";

export const Route = createFileRoute("/_app/support")({
  component: () => (
    <SectionPlaceholder
      icon={LifeBuoy}
      title="Freshdesk links are not live"
      body="Only tickets created after the integration is turned on will link by asset tag. Five qualifying tickets in a rolling 90 days opens a reliability review."
    />
  ),
});
