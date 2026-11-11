"use node";

import { readFileReceipt, signedFileUrl, tenantFilePrefix } from "@itam/shared";
import convert from "heic-convert";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, type ActionCtx } from "./_generated/server";
import { fileUploadUrl, requireFilesConfig } from "./lib/files";
import type { HeicSource } from "./photoConvertDb";

/**
 * HEIC → JPEG converter for stored photos. Chrome, Edge and Firefox cannot
 * show HEIC, so a HEIC photo is decoded here (libheif via heic-convert),
 * re-uploaded to R2 as JPEG, and the attachment is repointed at it.
 *
 * - New HEIC photos: `attachments:record` schedules `convertAttachment`.
 * - Photos stored before this existed, run once per deployment:
 *     npx convex run photoConvert:convertAll            (dev)
 *     npx convex run photoConvert:convertAll --prod     (prod)
 */

const JPEG_QUALITY = 0.8;

type Outcome = "converted" | "skipped" | "failed";

async function readSource(ctx: ActionCtx, source: HeicSource): Promise<Uint8Array | null> {
  if (source.fileKey) {
    const { origin, secret } = requireFilesConfig();
    const response = await fetch(await signedFileUrl(origin, secret, source.fileKey));
    if (!response.ok) {
      throw new Error(`read ${response.status}`);
    }
    return new Uint8Array(await response.arrayBuffer());
  }
  if (source.storageId) {
    const blob = await ctx.storage.get(source.storageId);
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  }
  return null;
}

async function uploadJpeg(tenantId: Id<"tenants">, jpeg: Uint8Array): Promise<string> {
  const { secret } = requireFilesConfig();
  const response = await fetch(await fileUploadUrl(tenantId, "photo"), {
    method: "POST",
    headers: { "content-type": "image/jpeg" },
    body: new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }),
  });
  if (!response.ok) {
    throw new Error(`upload ${response.status}: ${await response.text()}`);
  }
  const { storageId: token } = (await response.json()) as { storageId: string };
  const receipt = await readFileReceipt(secret, token);
  if (!receipt || !receipt.key.startsWith(tenantFilePrefix(tenantId))) {
    throw new Error("bad upload receipt");
  }
  return receipt.key;
}

async function convertOne(ctx: ActionCtx, attachmentId: Id<"attachments">): Promise<Outcome> {
  const source = await ctx.runQuery(internal.photoConvertDb.heicSource, { attachmentId });
  if (!source) {
    return "skipped";
  }
  try {
    const heic = await readSource(ctx, source);
    if (!heic) {
      return "skipped";
    }
    const jpeg = await convert({ buffer: heic, format: "JPEG", quality: JPEG_QUALITY });
    const fileKey = await uploadJpeg(source.tenantId, jpeg);
    const { adopted } = await ctx.runMutation(internal.photoConvertDb.adoptConverted, {
      attachmentId,
      fromFileKey: source.fileKey,
      fromStorageId: source.storageId,
      fileKey,
    });
    return adopted ? "converted" : "skipped";
  } catch (error) {
    console.error(`photoConvert ${attachmentId}: ${String(error)}`);
    return "failed";
  }
}

/** Converts one HEIC photo to JPEG. No-op when it is gone or already converted. */
export const convertAttachment = internalAction({
  args: { attachmentId: v.id("attachments") },
  handler: async (ctx, args): Promise<{ outcome: Outcome }> => {
    return { outcome: await convertOne(ctx, args.attachmentId) };
  },
});

/** Converts every stored HEIC photo, a batch at a time, rescheduling itself until done. */
export const convertAll = internalAction({
  args: {
    converted: v.optional(v.number()),
    skip: v.optional(v.array(v.id("attachments"))),
  },
  handler: async (ctx, args): Promise<{ converted: number; failed: number; done: boolean }> => {
    let converted = args.converted ?? 0;
    const skip = [...(args.skip ?? [])];
    const batch = await ctx.runQuery(internal.photoConvertDb.heicBatch, { skip });
    for (const attachmentId of batch) {
      const outcome = await convertOne(ctx, attachmentId);
      if (outcome === "converted") {
        converted += 1;
      } else {
        // Failed or untouchable rows are skipped for this run; run again to retry failures.
        skip.push(attachmentId);
      }
    }
    if (batch.length === 0) {
      console.log(`photoConvert:convertAll finished: converted ${converted}, not converted ${skip.length}`);
      return { converted, failed: skip.length, done: true };
    }
    await ctx.scheduler.runAfter(0, internal.photoConvert.convertAll, { converted, skip });
    return { converted, failed: skip.length, done: false };
  },
});
