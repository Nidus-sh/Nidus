import {
  readFileReceipt,
  signFileDelete,
  tenantFilePrefix,
  type FileDeleteRequest,
  type FilePurpose,
} from "@itam/shared";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { fileUploadUrl, filesConfig } from "./lib/files";
import { outboundFetch } from "./lib/outbound";

/**
 * R2 housekeeping for uploaded files (see lib/files.ts). The Worker owns the
 * bucket; Convex asks it to delete through a signed request.
 */
export const deleteObjects = internalAction({
  args: { keys: v.array(v.string()), prefixes: v.array(v.string()) },
  handler: async (_ctx, args) => {
    const config = filesConfig();
    if (!config || (args.keys.length === 0 && args.prefixes.length === 0)) {
      return { ok: false };
    }
    const request: FileDeleteRequest = { keys: args.keys, prefixes: args.prefixes, expiresAt: Date.now() + 5 * 60 * 1000 };
    const body = JSON.stringify(request);
    const response = await outboundFetch(`${config.origin}/files/delete`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-itam-signature": await signFileDelete(config.secret, body) },
      body,
    });
    if (!response.ok) {
      throw new Error(`R2 delete failed (${response.status}).`);
    }
    return { ok: true };
  },
});

type LegacyRow =
  | { table: "attachments"; id: Id<"attachments">; tenantId: Id<"tenants">; storageId: Id<"_storage"> }
  | { table: "invoices"; id: Id<"invoices">; tenantId: Id<"tenants">; storageId: Id<"_storage"> }
  | { table: "logo" | "favicon"; id: Id<"tenants">; tenantId: Id<"tenants">; storageId: Id<"_storage"> };

const MIGRATE_BATCH = 10;

/** Next rows that still point at Convex storage for an image, invoice, or branding file. */
export const legacyBatch = internalQuery({
  args: { skip: v.array(v.string()) },
  handler: async (ctx, args): Promise<LegacyRow[]> => {
    const skip = new Set(args.skip);
    const out: LegacyRow[] = [];
    for await (const row of ctx.db.query("attachments")) {
      if (row.storageId && !row.fileKey && !skip.has(row._id)) {
        out.push({ table: "attachments", id: row._id, tenantId: row.tenantId, storageId: row.storageId });
        if (out.length >= MIGRATE_BATCH) return out;
      }
    }
    for await (const row of ctx.db.query("invoices")) {
      if (row.storageId && !row.fileKey && !skip.has(row._id)) {
        out.push({ table: "invoices", id: row._id, tenantId: row.tenantId, storageId: row.storageId });
        if (out.length >= MIGRATE_BATCH) return out;
      }
    }
    for await (const company of ctx.db.query("tenants")) {
      if (company.logoStorageId && !company.logoFileKey && !skip.has(`logo:${company._id}`)) {
        out.push({ table: "logo", id: company._id, tenantId: company._id, storageId: company.logoStorageId });
      }
      if (company.faviconStorageId && !company.faviconFileKey && !skip.has(`favicon:${company._id}`)) {
        out.push({ table: "favicon", id: company._id, tenantId: company._id, storageId: company.faviconStorageId });
      }
      if (out.length >= MIGRATE_BATCH) return out;
    }
    return out;
  },
});

/** Points a row at its R2 copy and deletes the Convex storage file. */
export const adoptMigrated = internalMutation({
  args: {
    table: v.union(v.literal("attachments"), v.literal("invoices"), v.literal("logo"), v.literal("favicon")),
    id: v.string(),
    storageId: v.id("_storage"),
    fileKey: v.string(),
  },
  handler: async (ctx, args) => {
    if (args.table === "attachments") {
      const id = ctx.db.normalizeId("attachments", args.id);
      const row = id ? await ctx.db.get(id) : null;
      if (!row || row.storageId !== args.storageId) return;
      await ctx.db.patch(row._id, { fileKey: args.fileKey, storageId: undefined });
    } else if (args.table === "invoices") {
      const id = ctx.db.normalizeId("invoices", args.id);
      const row = id ? await ctx.db.get(id) : null;
      if (!row || row.storageId !== args.storageId) return;
      await ctx.db.patch(row._id, { fileKey: args.fileKey, storageId: undefined });
    } else {
      const id = ctx.db.normalizeId("tenants", args.id);
      const company = id ? await ctx.db.get(id) : null;
      if (!company) return;
      if (args.table === "logo") {
        if (company.logoStorageId !== args.storageId) return;
        await ctx.db.patch(company._id, { logoFileKey: args.fileKey, logoStorageId: undefined });
      } else {
        if (company.faviconStorageId !== args.storageId) return;
        await ctx.db.patch(company._id, { faviconFileKey: args.fileKey, faviconStorageId: undefined });
      }
    }
    try {
      await ctx.storage.delete(args.storageId);
    } catch {
      // Already gone.
    }
  },
});

const PURPOSE: Record<LegacyRow["table"], FilePurpose> = {
  attachments: "photo",
  invoices: "invoice",
  logo: "branding",
  favicon: "branding",
};

/**
 * One-time move of existing files from Convex storage to R2. Copies a batch,
 * then schedules itself until nothing is left. Run on each deployment after
 * ITAM_FILES_ORIGIN and ITAM_FILES_SECRET are set:
 *   npx convex run files:migrateLegacy            (dev)
 *   npx convex run files:migrateLegacy --prod     (prod)
 */
export const migrateLegacy = internalAction({
  args: { moved: v.optional(v.number()), skip: v.optional(v.array(v.string())) },
  handler: async (ctx, args): Promise<{ moved: number; skipped: number; done: boolean }> => {
    const config = filesConfig();
    if (!config) {
      throw new Error("Set ITAM_FILES_ORIGIN and ITAM_FILES_SECRET first.");
    }
    let moved = args.moved ?? 0;
    const skip = [...(args.skip ?? [])];
    const rows = await ctx.runQuery(internal.files.legacyBatch, { skip });
    for (const row of rows) {
      const skipId = row.table === "logo" || row.table === "favicon" ? `${row.table}:${row.id}` : row.id;
      try {
        const blob = await ctx.storage.get(row.storageId);
        if (!blob) {
          // The file is already gone; nothing to copy. Clear the dangling pointer.
          await ctx.runMutation(internal.files.dropMissing, { table: row.table, id: row.id, storageId: row.storageId });
          skip.push(skipId);
          continue;
        }
        const uploadUrl = await fileUploadUrl(row.tenantId, PURPOSE[row.table]);
        const response = await fetch(uploadUrl, {
          method: "POST",
          headers: { "content-type": blob.type || "application/octet-stream" },
          body: blob,
        });
        if (!response.ok) {
          throw new Error(`upload ${response.status}: ${await response.text()}`);
        }
        const { storageId: token } = (await response.json()) as { storageId: string };
        const receipt = await readFileReceipt(config.secret, token);
        if (!receipt || !receipt.key.startsWith(tenantFilePrefix(row.tenantId))) {
          throw new Error("bad receipt");
        }
        await ctx.runMutation(internal.files.adoptMigrated, {
          table: row.table,
          id: row.id,
          storageId: row.storageId,
          fileKey: receipt.key,
        });
        moved += 1;
      } catch (error) {
        // Failed rows are skipped for this run; run the migration again to retry them.
        skip.push(skipId);
        console.error(`files:migrateLegacy ${row.table} ${row.id}: ${String(error)}`);
      }
    }
    if (rows.length === 0) {
      console.log(`files:migrateLegacy finished: moved ${moved}, skipped ${skip.length} (see errors above)`);
      return { moved, skipped: skip.length, done: true };
    }
    await ctx.scheduler.runAfter(0, internal.files.migrateLegacy, { moved, skip });
    return { moved, skipped: skip.length, done: false };
  },
});

/** A legacy row whose Convex file no longer exists: unset the pointer. */
export const dropMissing = internalMutation({
  args: {
    table: v.union(v.literal("attachments"), v.literal("invoices"), v.literal("logo"), v.literal("favicon")),
    id: v.string(),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    if (args.table === "attachments") {
      const id = ctx.db.normalizeId("attachments", args.id);
      const row = id ? await ctx.db.get(id) : null;
      if (row?.storageId === args.storageId) await ctx.db.patch(row._id, { storageId: undefined });
    } else if (args.table === "invoices") {
      // An invoice without a file is useless, but deleting business records in a
      // migration is too aggressive; leave it and report it instead.
      console.warn(`files:migrateLegacy invoice ${args.id} has no stored file`);
    } else {
      const id = ctx.db.normalizeId("tenants", args.id);
      const company = id ? await ctx.db.get(id) : null;
      if (!company) return;
      if (args.table === "logo" && company.logoStorageId === args.storageId) {
        await ctx.db.patch(company._id, { logoStorageId: undefined });
      }
      if (args.table === "favicon" && company.faviconStorageId === args.storageId) {
        await ctx.db.patch(company._id, { faviconStorageId: undefined });
      }
    }
  },
});
