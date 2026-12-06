/// <reference types="vite/client" />
import {
  COUNT_SYNC_BATCH_SIZE,
  applyScanToDraft,
  createOfflineCountDraft,
  isCountFullySynced,
  parseOfflineCountDraft,
  planCountSyncBatches,
  removeCountLine,
  runCountSyncBatches,
  setLineQuantity,
  type OfflineCountDraft,
} from "@itam/shared";
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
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
const ADMIN_GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

function draftWith(count: number, now = 1_000): OfflineCountDraft {
  let draft = createOfflineCountDraft(now);
  for (let index = 0; index < count; index += 1) {
    draft = applyScanToDraft(draft, `CODE-${index}`, 1, now + index);
  }
  return draft;
}

describe("offline count batching", () => {
  test("splits pending lines into batches of at most 40, in order", () => {
    const draft = draftWith(95);
    expect(draft.lines).toHaveLength(95);
    const batches = planCountSyncBatches(draft);
    expect(batches.map((batch) => batch.lines.length)).toEqual([40, 40, 15]);
    expect(batches.flatMap((batch) => batch.lines.map((line) => line.scannedCode))).toEqual(
      draft.lines.map((line) => line.scannedCode),
    );
    expect(new Set(batches.map((batch) => batch.batchKey)).size).toBe(3);
    // Never larger than the server limit, even if asked.
    expect(planCountSyncBatches(draft, 500).every((batch) => batch.lines.length <= COUNT_SYNC_BATCH_SIZE)).toBe(
      true,
    );
    expect(planCountSyncBatches(createOfflineCountDraft(1))).toEqual([]);
  });

  test("the same pending lines plan the same batch keys (retry-safe)", () => {
    const draft = draftWith(50);
    expect(planCountSyncBatches(draft).map((batch) => batch.batchKey)).toEqual(
      planCountSyncBatches(parseOfflineCountDraft(JSON.stringify(draft))).map((batch) => batch.batchKey),
    );
  });

  test("resumes after a failed batch and only reports done when every batch landed", async () => {
    let draft = draftWith(95);
    const saved: OfflineCountDraft[] = [];
    let calls = 0;
    const first = await runCountSyncBatches(
      draft,
      async (batch) => {
        calls += 1;
        if (calls === 2) {
          throw new Error("Network request failed");
        }
        return { sessionId: "s1", applied: batch.lines.length, skipped: 0, unresolved: 0, discrepancies: 1 };
      },
      async (next) => {
        saved.push(next);
      },
    );
    expect(first.status).toBe("partial");
    expect(first.draft.syncedLineKeys).toHaveLength(40);
    expect(isCountFullySynced(first.draft)).toBe(false);
    expect(saved).toHaveLength(1);

    // The saved draft survives a restart (JSON round trip) with its progress.
    draft = parseOfflineCountDraft(JSON.stringify(saved[0]));
    expect(draft.syncedLineKeys).toHaveLength(40);
    expect(planCountSyncBatches(draft).map((batch) => batch.lines.length)).toEqual([40, 15]);

    const sent: string[][] = [];
    const second = await runCountSyncBatches(
      draft,
      async (batch) => {
        sent.push(batch.lines.map((line) => line.clientLineKey));
        return { sessionId: "s1", applied: batch.lines.length, skipped: 0, unresolved: 0, discrepancies: 0 };
      },
      async () => undefined,
    );
    expect(second.status).toBe("done");
    expect(second.totals).toMatchObject({ applied: 55, batchesSent: 2, sessionId: "s1" });
    expect(sent.flat()).not.toContain(draft.lines[0]!.clientLineKey);
    expect(isCountFullySynced(second.draft)).toBe(true);
  });

  test("synced lines are locked: no edits, no removal, no location change, new scans make new lines", () => {
    const draft = draftWith(3);
    const key = draft.lines[0]!.clientLineKey;
    const locked = { ...draft, syncedLineKeys: [key] };
    expect(setLineQuantity(locked, key, 9)).toBe(locked);
    expect(removeCountLine(locked, key)).toBe(locked);
    expect(applyScanToDraft(locked, "LOC:BIN-Z")).toBe(locked);
    const rescanned = applyScanToDraft(locked, draft.lines[0]!.scannedCode, 1, 9_999);
    expect(rescanned.lines).toHaveLength(4);
    expect(rescanned.lines[0]!.countedQuantity).toBe(1);
  });

  test("older drafts without syncedLineKeys still load", () => {
    const legacy = JSON.stringify({
      clientSessionKey: "count-old",
      locationCode: "BIN-A",
      lines: [{ clientLineKey: "l1", scannedCode: "A-1", countedQuantity: 2 }],
      updatedAt: 5,
    });
    const parsed = parseOfflineCountDraft(legacy);
    expect(parsed.syncedLineKeys).toEqual([]);
    expect(parsed.lines).toHaveLength(1);
  });
});

describe("batched count sync against the server", () => {
  test("95 lines in three batches, a retried batch is skipped, and later batches keep the session location", async () => {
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
    const admin = t.withIdentity({ subject: "ba-admin" });
    const bin = await admin.mutation(api.locations.create, { name: "Bin A", kind: "bin", code: "BIN-A" });

    // First batch names the location only through a scanned LOC: line.
    let draft = draftWith(94);
    draft = {
      ...draft,
      lines: [{ clientLineKey: "line-loc", scannedCode: "LOC:BIN-A", countedQuantity: 1 }, ...draft.lines],
    };
    expect(draft.lines).toHaveLength(95);

    let failOnce = true;
    const send = async (batch: { lines: OfflineCountDraft["lines"] }) => {
      const result = await admin.mutation(api.counts.sync, {
        clientSessionKey: draft.clientSessionKey,
        lines: batch.lines,
      });
      if (failOnce && result.applied > 0 && batch.lines[0]!.clientLineKey !== "line-loc") {
        // The server stored batch two, but the phone lost the reply.
        failOnce = false;
        throw new Error("Network request failed");
      }
      return result;
    };
    const first = await runCountSyncBatches(draft, send, async () => undefined);
    expect(first.status).toBe("partial");
    expect(first.draft.syncedLineKeys).toHaveLength(40);

    const second = await runCountSyncBatches(first.draft, send, async () => undefined);
    expect(second.status).toBe("done");
    // Batch two was resent: its 40 lines were skipped, not stored twice.
    expect(second.totals.skipped).toBe(40);
    expect(second.totals.applied).toBe(15);

    const session = await admin.query(api.counts.get, { sessionId: second.totals.sessionId! as never });
    expect(session.locationId).toBe(bin.locationId);
    const stored = await t.run(async (ctx) =>
      (await ctx.db.query("countLines").collect()).filter((line) => line.sessionId === session.id),
    );
    expect(stored).toHaveLength(95);
    expect(new Set(stored.map((line) => line.clientLineKey)).size).toBe(95);
    // Batches two and three named no location; their discrepancies still carry the session's.
    const flagged = await t.run(async (ctx) =>
      (await ctx.db.query("discrepancies").collect()).filter((row) => row.countSessionId === session.id),
    );
    expect(flagged.length).toBeGreaterThan(80);
    expect(flagged.filter((row) => row.locationId !== bin.locationId)).toEqual([]);
  });
});
