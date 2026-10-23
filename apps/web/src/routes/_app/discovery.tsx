import { createFileRoute } from "@tanstack/react-router";
import { Radar } from "lucide-react";
import { SectionPlaceholder } from "~/components/section-placeholder";

export const Route = createFileRoute("/_app/discovery")({
  component: () => (
    <SectionPlaceholder
      icon={Radar}
      title="The approval queue is empty by design"
      body="Hourly Intune and Datto sync lands in a later milestone. A serial match can only propose a link. IT has to approve before an asset exists."
    />
  ),
});
