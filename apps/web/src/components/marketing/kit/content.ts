import { ADDON_MONTHLY_MINOR, formatPriceMinor, PLANS } from "@itam/shared";

export type Faq = { q: string; a: string };

export const homeFaq: Faq[] = [
  {
    q: "Can we import our asset spreadsheet?",
    a: "Yes. Upload assets or stock as CSV and Nidus runs a dry run first, listing every row it would change. The import then commits all rows or none.",
  },
  {
    q: "Does a scan ever create an asset?",
    a: "No. A scan only looks a code up. Discovery from Intune suggests matches, and a person with permission approves each one.",
  },
  {
    q: "Which apps are there?",
    a: "The web app, phone and tablet apps for iPhone, iPad and Android for scanning and counts, and a desktop app for Mac, Windows and Linux with the full dashboard. Each signs in to your company the same way.",
  },
  {
    q: "What happens over the asset limit?",
    a: "Nothing stops working and adding assets is never blocked. On a paid web plan each extra asset is billed per month with the next invoice.",
  },
  {
    q: "Is single sign-on in every plan?",
    a: `Email and password with two-step and passkeys come with every plan. Entra single sign-on is an add-on at ${formatPriceMinor(ADDON_MONTHLY_MINOR)} a month, included on ${PLANS.business.label}.`,
  },
];
