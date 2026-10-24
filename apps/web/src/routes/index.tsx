import { createFileRoute, redirect } from "@tanstack/react-router";
import { MarketingLanding } from "~/components/marketing/landing";

const title = "ITAM · IT asset operations for each company";
const description =
  "Stand up a company on its own subdomain. Track tagged devices and stock, collect acknowledgments, and keep each company’s catalog and directory isolated. Company users sign in with Microsoft Entra.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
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
