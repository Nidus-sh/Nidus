/**
 * Tax exemption, set up by support only (#98). A company never asks in the
 * app: Admin → Billing says "Tax exempt? Contact us". Support collects the
 * certificate outside Nidus; an operator then records it here with its
 * number, issuing state or country, expiry and (optionally) the file, which
 * goes to R2 (purpose `tax`), never Convex storage.
 *
 * Saving sets the Stripe customer to `tax_exempt: exempt` (or `reverse` for
 * EU reverse charge); removal or expiry sets it back to `none`. Every change
 * is a platform audit event. Independent of nonprofit pricing.
 *
 * Off for now (`TAX_EXEMPT_ENABLED`): with Managed Payments Stripe is the
 * seller, so new exemptions are refused. Removing an old one still works.
 */
import { DAY_MS, LOCAL_PREVIEW_SLUG, TAX_EXEMPT_ENABLED, TAX_EXEMPT_WARN_DAYS } from "@itam/shared";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { writeAudit } from "./lib/audit";
import { loadBillingRow } from "./lib/billing";
import { itamError } from "./lib/errors";
import { discardUploaded, fileUploadUrl, resolveUpload, storedFileUrl } from "./lib/files";
import { companyBySlugUnsafe, requireReadyOperator } from "./platform";
import { taxExemptAudit } from "./stripe";
import { taxExemptKind } from "./validators";

const NUMBER_MAX = 100;
const REGION_MAX = 100;
const FILE_NAME_MAX = 200;
const CERTIFICATE_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

function requireTaxExemptOn() {
  if (!TAX_EXEMPT_ENABLED) {
    throw itamError("BAD_REQUEST", "Tax exemptions are turned off while Stripe is the seller of record (Managed Payments).");
  }
}

async function operatorCompany(ctx: QueryCtx | MutationCtx, slug: string) {
  const company = await companyBySlugUnsafe(ctx, slug);
  if (!company) throw itamError("NOT_FOUND", "Company was not found.");
  if (company.slug === LOCAL_PREVIEW_SLUG) throw itamError("BAD_REQUEST", "The localhost preview company is not managed here.");
  return company;
}

async function requireRow(ctx: MutationCtx, tenantId: Parameters<typeof loadBillingRow>[1]) {
  const row = await loadBillingRow(ctx, tenantId);
  if (!row) throw itamError("BAD_REQUEST", "This company is on legacy terms. Choose a plan for it first.");
  return row;
}

/** Upload URL for a certificate file, owned by the company it exempts. */
export const certificateUploadUrl = mutation({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    await requireReadyOperator(ctx);
    requireTaxExemptOn();
    const company = await operatorCompany(ctx, args.slug);
    return { uploadUrl: await fileUploadUrl(company._id, "tax") };
  },
});

export const setTaxExempt = mutation({
  args: {
    slug: v.string(),
    kind: taxExemptKind,
    certificateNumber: v.string(),
    region: v.string(),
    /** Null means it does not expire. */
    expiresAt: v.union(v.number(), v.null()),
    /** Upload receipt for a new certificate file; null keeps the one on file. */
    certificate: v.union(v.string(), v.null()),
    fileName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    requireTaxExemptOn();
    const company = await operatorCompany(ctx, args.slug);
    const row = await requireRow(ctx, company._id);
    const certificateNumber = args.certificateNumber.trim();
    const region = args.region.trim();
    if (!certificateNumber) throw itamError("BAD_REQUEST", "Enter the certificate number.");
    if (certificateNumber.length > NUMBER_MAX) throw itamError("BAD_REQUEST", `Keep the certificate number under ${NUMBER_MAX} characters.`);
    if (!region) throw itamError("BAD_REQUEST", "Enter the state or country that issued it.");
    if (region.length > REGION_MAX) throw itamError("BAD_REQUEST", `Keep the state or country under ${REGION_MAX} characters.`);
    const now = Date.now();
    if (args.expiresAt !== null && (!Number.isFinite(args.expiresAt) || args.expiresAt <= now)) {
      throw itamError("BAD_REQUEST", "The expiry must be in the future.");
    }
    let file = row.taxExempt?.fileKey
      ? { fileKey: row.taxExempt.fileKey, fileContentType: row.taxExempt.fileContentType, fileName: row.taxExempt.fileName }
      : {};
    if (args.certificate) {
      const uploaded = await resolveUpload(ctx, company._id, args.certificate, "tax");
      if (!uploaded) throw itamError("BAD_REQUEST", "That upload was not found. Try again.");
      if (uploaded.kind !== "r2" || !CERTIFICATE_TYPES.has(uploaded.contentType)) {
        await discardUploaded(ctx, uploaded);
        throw itamError("BAD_REQUEST", "The certificate must be a PDF or an image (JPEG, PNG, or WebP).");
      }
      // The old file stays in R2 as a record; it goes when the company is deleted.
      file = {
        fileKey: uploaded.fileKey,
        fileContentType: uploaded.contentType,
        fileName: args.fileName?.trim().slice(0, FILE_NAME_MAX) || undefined,
      };
    }
    const taxExempt = {
      kind: args.kind,
      certificateNumber,
      region,
      ...(args.expiresAt !== null ? { expiresAt: Math.floor(args.expiresAt) } : {}),
      ...file,
      setAt: now,
      setByOperatorId: operator._id,
    };
    await ctx.db.patch(row._id, { taxExempt, updatedByOperatorId: operator._id, updatedAt: now });
    await writeAudit(ctx, {
      tenantId: company._id,
      actorOperatorId: operator._id,
      action: row.taxExempt ? "platform.tax_exempt_updated" : "platform.tax_exempt_set",
      entityTable: "companyBilling",
      entityId: row._id,
      ...(row.taxExempt ? { beforeJson: JSON.stringify(taxExemptAudit(row.taxExempt)) } : {}),
      afterJson: JSON.stringify({ ...taxExemptAudit(taxExempt), slug: company.slug }),
    });
    await ctx.scheduler.runAfter(0, internal.stripe.reconcile, { tenantId: company._id });
    return { slug: company.slug };
  },
});

export const removeTaxExempt = mutation({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    const company = await operatorCompany(ctx, args.slug);
    const row = await requireRow(ctx, company._id);
    if (!row.taxExempt) return { slug: company.slug };
    await ctx.db.patch(row._id, { taxExempt: undefined, updatedByOperatorId: operator._id, updatedAt: Date.now() });
    await writeAudit(ctx, {
      tenantId: company._id,
      actorOperatorId: operator._id,
      action: "platform.tax_exempt_removed",
      entityTable: "companyBilling",
      entityId: row._id,
      beforeJson: JSON.stringify(taxExemptAudit(row.taxExempt)),
      afterJson: JSON.stringify({ slug: company.slug }),
    });
    await ctx.scheduler.runAfter(0, internal.stripe.reconcile, { tenantId: company._id });
    return { slug: company.slug };
  },
});

/** The console's certificate detail, with a signed link to the file. */
export async function taxExemptDetail(ctx: QueryCtx, row: { taxExempt?: NonNullable<Awaited<ReturnType<typeof loadBillingRow>>>["taxExempt"] }) {
  const value = row.taxExempt;
  if (!value) return null;
  const by = await ctx.db.get(value.setByOperatorId);
  return {
    kind: value.kind,
    certificateNumber: value.certificateNumber,
    region: value.region,
    expiresAt: value.expiresAt ?? null,
    fileName: value.fileName ?? null,
    fileUrl: value.fileKey ? await storedFileUrl(ctx, { fileKey: value.fileKey }) : null,
    setAt: value.setAt,
    setBy: by?.displayName ?? "Operator",
  };
}

/** Certificates that expire within 30 days, soonest first, for the console overview. */
export const expiring = query({
  args: {},
  handler: async (ctx) => {
    await requireReadyOperator(ctx);
    if (!TAX_EXEMPT_ENABLED) return [];
    const now = Date.now();
    const rows = await ctx.db
      .query("companyBilling")
      .withIndex("by_tax_exempt_expires", (q) => q.gt("taxExempt.expiresAt", 0).lte("taxExempt.expiresAt", now + TAX_EXEMPT_WARN_DAYS * DAY_MS))
      .take(100);
    const out = [];
    for (const row of rows) {
      if (!row.taxExempt?.expiresAt) continue;
      const company = await ctx.db.get(row.tenantId);
      if (!company) continue;
      out.push({
        slug: company.slug,
        name: company.name,
        kind: row.taxExempt.kind,
        certificateNumber: row.taxExempt.certificateNumber,
        region: row.taxExempt.region,
        expiresAt: row.taxExempt.expiresAt,
      });
    }
    return out;
  },
});
