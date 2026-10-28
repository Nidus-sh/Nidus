import { createFileRoute, redirect } from "@tanstack/react-router";
import { MarketingLanding } from "~/components/marketing/landing";

const title = "Nidus · IT asset management for each company";
const description =
  "Nidus is IT asset management on a company subdomain. Track tagged devices and stock, collect acknowledgments, and keep each company’s catalog and directory isolated. Company users sign in with email and password; Microsoft Entra single sign-on is an optional add-on.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Nidus" },
      { property: "og:url", content: "https://nidus.sh" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
    ],
  }),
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
  component: MarketingLanding,
});
