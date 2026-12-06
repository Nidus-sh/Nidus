import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import type { EmailBrand } from "./templates";
import { storedFileUrl } from "../files";

/** Gmail and Outlook do not render SVG (or ICO) in mail, so only raster logos go in the header. */
const EMAIL_SAFE_LOGO = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/**
 * The white-label brand for a company's email: name, colors and, when the
 * uploaded logo is a raster image, its public storage URL. A company without a
 * usable logo shows its name only; it never falls back to the Nidus mark.
 */
export async function companyEmailBrand(ctx: QueryCtx | MutationCtx, company: Doc<"tenants">): Promise<EmailBrand> {
  let logoUrl: string | null = null;
  if (company.logoFileKey) {
    if (company.logoContentType && EMAIL_SAFE_LOGO.has(company.logoContentType.toLowerCase())) {
      logoUrl = await storedFileUrl(ctx, { fileKey: company.logoFileKey });
    }
  } else if (company.logoStorageId) {
    const file = await ctx.db.system.get(company.logoStorageId);
    if (file?.contentType && EMAIL_SAFE_LOGO.has(file.contentType.toLowerCase())) {
      logoUrl = await ctx.storage.getUrl(company.logoStorageId);
    }
  }
  return {
    name: company.brandName?.trim() || company.name,
    primaryColor: company.primaryColor,
    accentColor: company.accentColor,
    logoUrl,
    logoBackground: company.logoBackgroundColor ?? null,
  };
}
