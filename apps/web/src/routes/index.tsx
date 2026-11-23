import { createFileRoute, redirect } from "@tanstack/react-router";
import { MarketingHome } from "~/components/marketing/kit/home";
import { kitHead } from "~/lib/kit-head";
import { siteOrigin } from "~/lib/seo-head";
import { organizationJsonLd, softwareApplicationJsonLd, websiteJsonLd } from "~/lib/seo";

export const Route = createFileRoute("/")({
  head: () => {
    const origin = siteOrigin();
    return kitHead("/", [organizationJsonLd(origin), websiteJsonLd(origin), softwareApplicationJsonLd(origin)]);
  },
  beforeLoad: ({ context }) => {
    if (context.hostResolution.kind === "company") {
      if (context.isAuthenticated) {
        throw redirect({ to: "/dashboard" });
      }
      throw redirect({ to: "/sign-in", search: { company: context.hostResolution.slug } });
    }
    if (context.hostResolution.kind === "platform") {
      throw redirect({ to: "/platform" });
    }
  },
  component: MarketingHome,
});
