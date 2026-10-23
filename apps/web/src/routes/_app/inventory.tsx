import { createFileRoute } from "@tanstack/react-router";
import { Warehouse } from "lucide-react";
import { SectionPlaceholder } from "~/components/section-placeholder";

export const Route = createFileRoute("/_app/inventory")({
  component: () => (
    <SectionPlaceholder
      icon={Warehouse}
      title="Stock movements are not open yet"
      body="Receipts, issues, returns, transfers, adjustments, and counts will each write a movement, a balance change, and an audit event in one transaction."
    />
  ),
});
