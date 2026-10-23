import { createFileRoute } from "@tanstack/react-router";
import { Users } from "lucide-react";
import { SectionPlaceholder } from "~/components/section-placeholder";

export const Route = createFileRoute("/_app/people")({
  component: () => (
    <SectionPlaceholder
      icon={Users}
      title="Directory profiles come after sign-in"
      body="A successful Entra sign-in can record a person. It does not assign equipment. Custody history and offboarding stay in the custody milestone."
    />
  ),
});
