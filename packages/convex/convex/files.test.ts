/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test } from "vitest";
import { handleFileRequest, readFileReceipt, type FileBucket, type FileObject } from "@itam/shared";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob([
  "./**/*.ts",
  "!./**/*.test.ts",
  "!./auth.ts",
  "!./auth.config.ts",
  "!./convex.config.ts",
  "!./http.ts",
  "!./entra.ts",
]);

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";
const CLIENT_B = "33333333-3333-4333-8333-333333333333";
const ADMIN_GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const VIEWER_GROUP = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const VIEWER_OID = "12121212-1212-4212-8212-121212121212";
const OTHER_OID = "56565656-5656-4565-8565-565656565656";

async function boot() {
  process.env.MICROSOFT_TENANT_ID = TENANT_A;
  process.env.ITAM_BOOTSTRAP_ADMIN_GROUP_ID = ADMIN_GROUP;
  process.env.ITAM_SIGNUP_ENABLED = "true";
  const t = convexTest(schema, modules);
  await t.mutation(api.authz.ensureSystemRoles, {});
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: "ba-admin",
    entraObjectId: ADMIN_OID,
    entraTenantId: TENANT_A,
    displayName: "Ada Admin",
    groupIds: [ADMIN_GROUP],
    source: "graph",
  });
  await t.mutation(internal.tenants.provision, {
    name: "Northwind",
    slug: "northwind",
    entraDirectoryId: TENANT_B,
    clientId: CLIENT_B,
    clientSecret: "northwind-secret",
  });
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: "ba-other",
    entraObjectId: OTHER_OID,
    entraTenantId: TENANT_B,
    displayName: "Bea North",
    groupIds: [],
    source: "graph",
  });
  return {
    t,
    admin: t.withIdentity({ subject: "ba-admin" }),
    other: t.withIdentity({ subject: "ba-other" }),
  };
}

const ORIGIN = "https://files.test";
const SECRET = "test-files-secret-0123456789abcdef0123456789";
const ENCRYPTION_KEY = Buffer.from(new Uint8Array(32).fill(7)).toString("base64url");

/** In-memory stand-in for the Worker's R2 binding. */
function fakeBucket() {
  const objects = new Map<string, { bytes: ArrayBuffer; contentType: string }>();
  const bucket: FileBucket = {
    head: async (key) => (objects.has(key) ? {} : null),
    get: async (key): Promise<FileObject | null> => {
      const found = objects.get(key);
      return found
        ? { body: new Blob([found.bytes]).stream(), size: found.bytes.byteLength, httpMetadata: { contentType: found.contentType } }
        : null;
    },
    put: async (key, value, options) => {
      // R2 returns null when the `onlyIf` precondition fails.
      if (options.onlyIf?.etagDoesNotMatch === "*" && objects.has(key)) return null;
      objects.set(key, { bytes: value, contentType: options.httpMetadata.contentType });
      return {};
    },
    delete: async (keys) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key);
    },
    list: async ({ prefix }) => ({
      objects: [...objects.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })),
      truncated: false,
    }),
  };
  return { bucket, objects };
}

function worker(bucket: FileBucket, now?: () => number) {
  return (url: string, init?: RequestInit) =>
    handleFileRequest(new Request(url, init), { bucket, secret: SECRET, encryptionKey: ENCRYPTION_KEY, ...(now ? { now } : {}) });
}

async function uploadTo(call: ReturnType<typeof worker>, uploadUrl: string, body: string, type: string) {
  const response = await call(uploadUrl, { method: "POST", headers: { "content-type": type }, body });
  expect(response.status).toBe(200);
  return ((await response.json()) as { storageId: string }).storageId;
}

function useFilesEnv() {
  process.env.ITAM_FILES_ORIGIN = ORIGIN;
  process.env.ITAM_FILES_SECRET = SECRET;
}

afterEach(() => {
  delete process.env.ITAM_FILES_ORIGIN;
  delete process.env.ITAM_FILES_SECRET;
});

test("the Worker refuses to run without an encryption key", async () => {
  const response = await handleFileRequest(new Request(`${ORIGIN}/files/upload`, { method: "POST" }), {
    bucket: fakeBucket().bucket,
    secret: SECRET,
    encryptionKey: null,
  });
  expect(response.status).toBe(503);
});

test("files default to nidus.sh URLs", async () => {
  process.env.ITAM_FILES_SECRET = SECRET;
  const { admin } = await boot();
  const { uploadUrl } = await admin.mutation(api.attachments.generateUploadUrl, {});
  expect(uploadUrl.startsWith("https://nidus.sh/files/upload?")).toBe(true);
});

async function makeAsset(client: ReturnType<Awaited<ReturnType<typeof boot>>["t"]["withIdentity"]>, tag: string) {
  const category = await client.mutation(api.categories.create, { name: `Cat ${tag}`, kind: "asset" });
  const created = await client.mutation(api.assets.create, {
    assetTag: tag,
    categoryId: category.categoryId,
    name: `Asset ${tag}`,
    condition: "good",
    status: "in_stock",
    serials: [],
    customFields: [],
  });
  return created.assetId;
}

describe("R2 file uploads", () => {
  test("a photo goes to R2, not Convex storage, and reads back through a signed URL", async () => {
    useFilesEnv();
    const { t, admin } = await boot();
    const { bucket, objects } = fakeBucket();
    const call = worker(bucket);
    const assetId = await makeAsset(admin, "R2-1");

    const { uploadUrl } = await admin.mutation(api.attachments.generateUploadUrl, {});
    expect(uploadUrl.startsWith(`${ORIGIN}/files/upload?`)).toBe(true);
    const storageId = await uploadTo(call, uploadUrl, "jpeg-bytes", "image/jpeg");
    await admin.mutation(api.attachments.record, {
      ownerTable: "assets",
      assetId,
      storageId,
      kind: "photo",
      fileName: "front.jpg",
      contentType: "image/jpeg",
    });

    expect(objects.size).toBe(1);
    // At rest in R2 the file is ciphertext with a generic type.
    const [atRest] = [...objects.values()];
    expect(atRest!.contentType).toBe("application/octet-stream");
    expect(new TextDecoder().decode(atRest!.bytes)).not.toContain("jpeg-bytes");
    const stored = await t.run(async (ctx) => await ctx.db.system.query("_storage").collect());
    expect(stored).toHaveLength(0);

    const listed = await admin.query(api.attachments.listForOwner, { ownerTable: "assets", assetId });
    const url = listed.attachments[0]!.url!;
    expect(url.startsWith(`${ORIGIN}/files/t/`)).toBe(true);
    const read = await call(url);
    expect(read.status).toBe(200);
    expect(await read.text()).toBe("jpeg-bytes");
    expect(read.headers.get("content-type")).toBe("image/jpeg");
    expect(read.headers.get("content-security-policy")).toContain("sandbox");

    // A blob copied to another key does not decrypt there.
    const [[key, blob]] = [...objects.entries()];
    const otherKey = key!.replace(/[^/]+$/, "00000000-0000-4000-8000-000000000000");
    objects.set(otherKey, blob!);
    const { signedFileUrl } = await import("@itam/shared");
    expect((await call(await signedFileUrl(ORIGIN, SECRET, otherKey))).status).toBe(500);

    // Upload tickets are single use.
    const reuse = await call(uploadUrl, { method: "POST", headers: { "content-type": "image/jpeg" }, body: "again" });
    expect(reuse.status).toBe(409);
    // A tampered signature is refused.
    expect((await call(url.replace(/sig=.*/, "sig=AAAA"))).status).toBe(403);

    // Photo links expire: a day later the same link is refused, and the
    // expiry cannot be pushed out without breaking the signature.
    expect(url).toMatch(/[?&]exp=\d+&sig=/);
    expect(read.headers.get("cache-control")).not.toContain("immutable");
    const later = worker(bucket, () => Date.now() + 25 * 60 * 60 * 1000);
    expect((await later(url)).status).toBe(403);
    const pushed = url.replace(/exp=(\d+)/, (_, exp) => `exp=${Number(exp) + 12 * 60 * 60 * 1000}`);
    expect((await call(pushed)).status).toBe(403);
    // Without an expiry a private file link is refused.
    expect((await call(url.replace(/exp=\d+&/, ""))).status).toBe(403);
  });

  test("a plain Convex storage id is refused outside tests", async () => {
    useFilesEnv();
    const { t, admin } = await boot();
    const assetId = await makeAsset(admin, "R2-LEGACY");
    const storageId = await t.run(async (ctx) => ctx.storage.store(new Blob(["x"], { type: "image/jpeg" })));
    delete process.env.ITAM_ALLOW_LEGACY_UPLOADS;
    await expect(
      admin.mutation(api.attachments.record, {
        ownerTable: "assets",
        assetId,
        storageId,
        kind: "photo",
        fileName: "old.jpg",
        contentType: "image/jpeg",
      }),
    ).rejects.toThrow(/not valid/);
  });

  test("two uploads racing on one ticket store the file once", async () => {
    useFilesEnv();
    const { admin } = await boot();
    const { bucket, objects } = fakeBucket();
    // Both requests pass the head() fast path before either writes.
    const racing: FileBucket = { ...bucket, head: async () => null };
    const call = worker(racing);
    const { uploadUrl } = await admin.mutation(api.attachments.generateUploadUrl, {});
    const first = await call(uploadUrl, { method: "POST", headers: { "content-type": "image/jpeg" }, body: "one" });
    const second = await call(uploadUrl, { method: "POST", headers: { "content-type": "image/jpeg" }, body: "two" });
    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect(objects.size).toBe(1);
  });

  test("an upload for one company cannot be recorded by another", async () => {
    useFilesEnv();
    const { admin, other } = await boot();
    const call = worker(fakeBucket().bucket);
    await other.mutation(api.categories.create, { name: "Cat", kind: "asset" });
    const { uploadUrl } = await admin.mutation(api.attachments.generateUploadUrl, {});
    const storageId = await uploadTo(call, uploadUrl, "bytes", "image/png");
    const theirs = await makeAsset(other, "R2-2");
    await expect(
      other.mutation(api.attachments.record, {
        ownerTable: "assets",
        assetId: theirs,
        storageId,
        kind: "photo",
        fileName: "x.png",
        contentType: "image/png",
      }),
    ).rejects.toThrow(/not valid/);
  });

  test("a photo ticket cannot be used for an invoice, and forged receipts fail", async () => {
    useFilesEnv();
    const { admin } = await boot();
    const call = worker(fakeBucket().bucket);
    const { uploadUrl } = await admin.mutation(api.attachments.generateUploadUrl, {});
    const storageId = await uploadTo(call, uploadUrl, "bytes", "image/png");
    await expect(
      admin.mutation(api.invoices.save, { storageId, fileName: "inv.png", contentType: "image/png" }),
    ).rejects.toThrow(/not valid/);
    const receipt = (await readFileReceipt(SECRET, storageId))!;
    const forged = `r2.${Buffer.from(JSON.stringify({ ...receipt, size: 1 })).toString("base64url")}.${storageId.split(".")[2]}`;
    await expect(
      admin.mutation(api.attachments.record, {
        ownerTable: "assets",
        assetId: await makeAsset(admin, "R2-3"),
        storageId: forged,
        kind: "photo",
        fileName: "x.png",
        contentType: "image/png",
      }),
    ).rejects.toThrow(/not valid/);
  });

  test("invoices dedupe by content and the duplicate upload is deleted", async () => {
    useFilesEnv();
    const { t, admin } = await boot();
    const call = worker(fakeBucket().bucket);
    const first = await admin.mutation(api.invoices.generateUploadUrl, {});
    const a = await admin.mutation(api.invoices.save, {
      storageId: await uploadTo(call, first.uploadUrl, "%PDF-1 same", "application/pdf"),
      fileName: "a.pdf",
      contentType: "application/pdf",
    });
    const second = await admin.mutation(api.invoices.generateUploadUrl, {});
    const b = await admin.mutation(api.invoices.save, {
      storageId: await uploadTo(call, second.uploadUrl, "%PDF-1 same", "application/pdf"),
      fileName: "b.pdf",
      contentType: "application/pdf",
    });
    expect(a.ok && b.ok && b.reused && b.invoiceId === a.invoiceId).toBe(true);
    const scheduled = await t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());
    expect(scheduled.some((job) => job.name.includes("deleteObjects"))).toBe(true);
  });

  test("uploads refuse expired tickets and disallowed types; deletes need a signature", async () => {
    useFilesEnv();
    const { admin } = await boot();
    const { bucket, objects } = fakeBucket();
    const { uploadUrl } = await admin.mutation(api.attachments.generateUploadUrl, {});
    const late = worker(bucket, () => Date.now() + 60 * 60 * 1000);
    expect((await late(uploadUrl, { method: "POST", headers: { "content-type": "image/png" }, body: "x" })).status).toBe(403);
    const call = worker(bucket);
    expect((await call(uploadUrl, { method: "POST", headers: { "content-type": "text/html" }, body: "<b>" })).status).toBe(415);
    await uploadTo(call, uploadUrl, "x", "image/png");
    const body = JSON.stringify({ keys: [...objects.keys()], prefixes: [], expiresAt: Date.now() + 60_000 });
    expect((await call(`${ORIGIN}/files/delete`, { method: "POST", body })).status).toBe(403);
    expect(objects.size).toBe(1);
  });

  test("without R2 configured, uploads fail clearly instead of falling back to Convex storage", async () => {
    process.env.ITAM_FILES_ORIGIN = ORIGIN;
    const { admin } = await boot();
    await expect(admin.mutation(api.attachments.generateUploadUrl, {})).rejects.toThrow(/not set up/);
  });
});
