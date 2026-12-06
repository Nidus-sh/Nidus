import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { writeAudit } from "./lib/audit";
import { hashPassword } from "./lib/password";
import { endOtherSessions } from "./lib/authCleanup";
import { queueSecurityNotice } from "./lib/email/notices";
import { itamError } from "./lib/errors";
import { bytesToBase64Url, resolvePasskeyCeremony } from "@itam/shared";
import {
  consoleUnlocked,
  identitySessionId,
  normalizeOperatorEmail,
  operatorByEmail,
  operatorBySubject,
  platformAdminEmail,
  platformEmailDecision,
  recordOperatorSessionFactor,
  revokeOperatorSessionFactors,
  sessionFactorFor,
} from "./lib/platformAuth";
import { decodeBounded, readClientData, verifyAssertion, verifyRegistration } from "./lib/webauthn";
import {
  assertTenetPatch,
  loadCompanyOverride,
  loadGlobalTenets,
  loadTenets,
  publicCompanyUrl,
  signupPolicy,
} from "./lib/tenets";
import { commitTotpAttempt } from "./lib/operatorAttempt";
import { generateTotpSecret, otpauthUrl, totpMatchCounter } from "./lib/totp";
import { mergeTenets, normalizeCompanyOverride, normalizeTenets } from "@itam/shared";
import { openSecret, sealSecret } from "./lib/secretBox";

const TOTP_CODE = v.string();

function cleanName(value: string) {
  const name = value.trim();
  if (name.length < 2 || name.length > 80) {
    throw itamError("BAD_REQUEST", "Display name must be 2–80 characters.");
  }
  return name;
}

async function requireIdentity(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw itamError("UNAUTHENTICATED", "Sign in required.");
  }
  return identity;
}

async function operatorForIdentity(ctx: QueryCtx | MutationCtx) {
  const identity = await requireIdentity(ctx);
  const bySubject = await operatorBySubject(ctx, identity.subject);
  const operator = bySubject ?? (identity.email ? await operatorByEmail(ctx, identity.email) : null);
  if (!operator || operator.disabledAt) {
    throw itamError("FORBIDDEN", "This session is not a platform operator.");
  }
  if (operator.betterAuthUserId && operator.betterAuthUserId !== identity.subject) {
    throw itamError("FORBIDDEN", "This session is not a platform operator.");
  }
  return { identity, operator, sessionId: identitySessionId(identity) };
}

export async function requireReadyOperator(ctx: QueryCtx | MutationCtx) {
  const found = await operatorForIdentity(ctx);
  if (!found.operator.totpEnrolled) {
    throw itamError("FORBIDDEN", "Enroll two-factor authentication before using the operator console.");
  }
  const factor = await sessionFactorFor(ctx, found.sessionId);
  if (!consoleUnlocked(found.operator, factor)) {
    throw itamError("FORBIDDEN", "Enter the current two-factor code before using the operator console.");
  }
  return found;
}

function sessionState(
  operator: Doc<"platformOperators">,
  factor: Doc<"operatorSessionFactors"> | null,
) {
  if (!operator.totpEnrolled) {
    return {
      state: "needs_enrollment" as const,
      email: operator.email,
      displayName: operator.displayName,
    };
  }
  if (!consoleUnlocked(operator, factor)) {
    return {
      state: "needs_totp" as const,
      email: operator.email,
      displayName: operator.displayName,
    };
  }
  return {
    state: "ready" as const,
    email: operator.email,
    displayName: operator.displayName,
  };
}

const sessionValidator = v.union(
  v.object({ state: v.literal("signed_out") }),
  v.object({ state: v.literal("not_operator"), email: v.string() }),
  v.object({
    state: v.union(v.literal("needs_enrollment"), v.literal("needs_totp"), v.literal("ready")),
    email: v.string(),
    displayName: v.string(),
  }),
);

export const bootstrapStatus = query({
  args: {},
  returns: v.object({ open: v.boolean(), emailConfigured: v.boolean() }),
  handler: async (ctx) => {
    const emailConfigured = platformAdminEmail().length > 0;
    const existing = await ctx.db.query("platformOperators").take(1);
    return { open: emailConfigured && platformBootstrapCode() !== null && existing.length === 0, emailConfigured };
  },
});

/**
 * Deploy-time secret that must accompany the first operator's creation and
 * first sign-in. Knowing ITAM_PLATFORM_ADMIN_EMAIL alone is not enough to
 * claim the console on a fresh deployment. Unset means bootstrap is closed.
 */
function platformBootstrapCode() {
  const code = process.env.ITAM_PLATFORM_BOOTSTRAP_CODE?.trim() ?? "";
  return code.length >= 16 ? code : null;
}

function sameSecret(left: string, right: string) {
  if (left.length !== right.length) {
    return false;
  }
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return mismatch === 0;
}

export const session = query({
  args: {},
  returns: sessionValidator,
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return { state: "signed_out" as const };
    }
    const bySubject = await operatorBySubject(ctx, identity.subject);
    const operator = bySubject ?? (identity.email ? await operatorByEmail(ctx, identity.email) : null);
    if (!operator || operator.disabledAt) {
      return { state: "not_operator" as const, email: identity.email ?? "" };
    }
    return sessionState(operator, await sessionFactorFor(ctx, identitySessionId(identity)));
  },
});

export const bootstrap = mutation({
  args: { email: v.string(), displayName: v.string(), bootstrapCode: v.string() },
  handler: async (ctx, args) => {
    const expected = platformAdminEmail();
    const bootstrapCode = platformBootstrapCode();
    if (!expected || !bootstrapCode) {
      throw itamError(
        "MISCONFIGURED",
        "Set ITAM_PLATFORM_ADMIN_EMAIL and ITAM_PLATFORM_BOOTSTRAP_CODE (16+ characters) before the first platform operator can be created.",
      );
    }
    if (!sameSecret(args.bootstrapCode.trim(), bootstrapCode)) {
      throw itamError("FORBIDDEN", "That bootstrap code is not right.");
    }
    const existing = await ctx.db.query("platformOperators").take(1);
    if (existing.length > 0) {
      throw itamError("FORBIDDEN", "A platform operator already exists.");
    }
    const email = normalizeOperatorEmail(args.email);
    if (email !== expected) {
      throw itamError("FORBIDDEN", "That email is not the configured platform operator.");
    }
    const now = Date.now();
    const operatorId = await ctx.db.insert("platformOperators", {
      email,
      displayName: cleanName(args.displayName),
      totpEnrolled: false,
      // The first password sign-in must present the same code, so nobody else
      // can set the password between bootstrap and that sign-in.
      setupCodeHash: await hashPassword(bootstrapCode),
      createdAt: now,
      updatedAt: now,
    });
    await writeAudit(ctx, {
      actorOperatorId: operatorId,
      action: "platform.operator_bootstrapped",
      entityTable: "platformOperators",
      entityId: operatorId,
      afterJson: JSON.stringify({ email }),
    });
    return { email };
  },
});

export const linkSession = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await requireIdentity(ctx);
    const email = normalizeOperatorEmail(identity.email);
    const operator = email ? await operatorByEmail(ctx, email) : null;
    if (!operator || operator.disabledAt) {
      throw itamError("FORBIDDEN", "This session is not a platform operator.");
    }
    if (operator.betterAuthUserId && operator.betterAuthUserId !== identity.subject) {
      throw itamError("FORBIDDEN", "This operator is already linked to another sign-in.");
    }
    if (operator.betterAuthUserId !== identity.subject) {
      await ctx.db.patch(operator._id, { betterAuthUserId: identity.subject, updatedAt: Date.now() });
    }
    const users = await ctx.db
      .query("users")
      .withIndex("by_better_auth_user_id", (q) => q.eq("betterAuthUserId", identity.subject))
      .take(1);
    return { linked: true as const, companyUser: users.length > 0 };
  },
});

export const beginTotpEnrollment = mutation({
  args: {},
  handler: async (ctx) => {
    const { operator } = await operatorForIdentity(ctx);
    if (operator.totpEnrolled) {
      throw itamError("BAD_REQUEST", "Two-factor authentication is already enrolled.");
    }
    const secret = generateTotpSecret();
    await ctx.db.patch(operator._id, {
      totpSecret: sealSecret(secret, "totp", "platform"),
      totpVerifiedAt: undefined,
      updatedAt: Date.now(),
    });
    return { secret, otpauthUrl: otpauthUrl(operator.email, secret) };
  },
});

export const confirmTotp = mutation({
  args: { code: TOTP_CODE },
  handler: async (ctx, args) => {
    const { operator, sessionId } = await operatorForIdentity(ctx);
    if (operator.totpEnrolled) {
      throw itamError("BAD_REQUEST", "Two-factor authentication is already enrolled.");
    }
    if (!operator.totpSecret) {
      throw itamError("BAD_REQUEST", "Start two-factor setup before confirming a code.");
    }
    const now = Date.now();
    const counter = await totpMatchCounter(openSecret(operator.totpSecret, "totp", "platform"), args.code, now);
    const result = await commitTotpAttempt(ctx, {
      email: operator.email,
      purpose: "enroll",
      matched: counter !== null,
      counter,
      sessionId,
      clientIp: null,
      now,
    });
    return { enrolled: result.status === "ok", status: result.status };
  },
});

export const verifyTotp = mutation({
  args: { code: TOTP_CODE },
  handler: async (ctx, args) => {
    const { operator, sessionId } = await operatorForIdentity(ctx);
    if (!operator.totpEnrolled || !operator.totpSecret) {
      throw itamError("BAD_REQUEST", "Enroll a verification app first.");
    }
    const now = Date.now();
    const counter = await totpMatchCounter(openSecret(operator.totpSecret, "totp", "platform"), args.code, now);
    const result = await commitTotpAttempt(ctx, {
      email: operator.email,
      purpose: "verify",
      matched: counter !== null,
      counter,
      sessionId,
      clientIp: null,
      now,
    });
    return { verified: result.status === "ok", status: result.status };
  },
});

const tenetValidator = v.object({
  discovery: v.object({
    requireHumanApproval: v.boolean(),
    neverAutoRetireOnAbsence: v.boolean(),
  }),
  freshdesk: v.object({
    windowDays: v.number(),
    qualifyingCount: v.number(),
    reviewsNeverAutoRetire: v.boolean(),
    recurringThreshold: v.number(),
  }),
  custody: v.object({
    acknowledgmentRequired: v.boolean(),
    intunePrimaryUserSuggestionOnly: v.boolean(),
  }),
  operations: v.object({
    countSyncNeverAutoCreates: v.boolean(),
    adjustmentsNeedApproval: v.boolean(),
  }),
  catalog: v.object({
    softArchiveOnly: v.boolean(),
    serialOptional: v.boolean(),
    tagUniquePerCompany: v.boolean(),
  }),
  notifications: v.object({
    quietHourStartUtc: v.number(),
    quietHourEndUtc: v.number(),
    digestHourUtc: v.number(),
    digestMinuteUtc: v.number(),
    ackReminderHours: v.array(v.number()),
  }),
  signup: v.object({
    publicEnabled: v.union(v.boolean(), v.null()),
    apexDomain: v.string(),
  }),
  billing: v.object({
    appStoreEnabled: v.boolean(),
  }),
});

export const getTenets = query({
  args: {},
  returns: v.object({
    tenets: tenetValidator,
    apexDomain: v.string(),
    signupEnabled: v.boolean(),
  }),
  handler: async (ctx) => {
    await requireReadyOperator(ctx);
    const policy = await signupPolicy(ctx);
    return { tenets: policy.tenets, apexDomain: policy.apexDomain, signupEnabled: policy.enabled };
  },
});

export const updateTenets = mutation({
  args: { tenets: v.any() },
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    assertTenetPatch(args.tenets);
    const before = await loadGlobalTenets(ctx);
    const next = normalizeTenets(args.tenets);
    if (next.catalog.tagUniquePerCompany === false) {
      throw itamError("BAD_REQUEST", "Asset tags stay unique per company. Lookups use the tag as the business key.");
    }
    const now = Date.now();
    const existing = await ctx.db
      .query("platformSettings")
      .withIndex("by_key", (q) => q.eq("key", "global"))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { settingsJson: JSON.stringify(next), updatedAt: now });
    } else {
      await ctx.db.insert("platformSettings", { key: "global", settingsJson: JSON.stringify(next), updatedAt: now });
    }
    await writeAudit(ctx, {
      actorOperatorId: operator._id,
      action: "platform.tenets_updated",
      entityTable: "platformSettings",
      entityId: "global",
      beforeJson: JSON.stringify(before),
      afterJson: JSON.stringify(next),
    });
    return { tenets: next };
  },
});

export const companyTenets = query({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    await requireReadyOperator(ctx);
    const company = await companyBySlugUnsafe(ctx, args.slug);
    if (!company) {
      throw itamError("NOT_FOUND", "Company was not found.");
    }
    const override = await loadCompanyOverride(ctx, company._id);
    const effective = await loadTenets(ctx, company._id);
    return { slug: company.slug, override, effective };
  },
});

export const updateCompanyTenets = mutation({
  args: { slug: v.string(), override: v.any() },
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    assertTenetPatch(args.override);
    const company = await companyBySlugUnsafe(ctx, args.slug);
    if (!company) {
      throw itamError("NOT_FOUND", "Company was not found.");
    }
    const before = await loadCompanyOverride(ctx, company._id);
    const next = normalizeCompanyOverride(args.override);
    if (next.catalog?.tagUniquePerCompany === false) {
      throw itamError("BAD_REQUEST", "Asset tags stay unique per company. Lookups use the tag as the business key.");
    }
    const now = Date.now();
    const existing = await ctx.db
      .query("platformTenetOverrides")
      .withIndex("by_company", (q) => q.eq("tenantId", company._id))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { settingsJson: JSON.stringify(next), updatedAt: now });
    } else {
      await ctx.db.insert("platformTenetOverrides", {
        tenantId: company._id,
        settingsJson: JSON.stringify(next),
        updatedAt: now,
      });
    }
    const effective = mergeTenets(await loadGlobalTenets(ctx), next);
    await writeAudit(ctx, {
      tenantId: company._id,
      actorOperatorId: operator._id,
      action: "platform.company_tenets_updated",
      entityTable: "platformTenetOverrides",
      entityId: company._id,
      beforeJson: JSON.stringify(before),
      afterJson: JSON.stringify(next),
    });
    return { slug: company.slug, override: next, effective };
  },
});

export const clearCompanyTenets = mutation({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    const company = await companyBySlugUnsafe(ctx, args.slug);
    if (!company) {
      throw itamError("NOT_FOUND", "Company was not found.");
    }
    const existing = await ctx.db
      .query("platformTenetOverrides")
      .withIndex("by_company", (q) => q.eq("tenantId", company._id))
      .unique();
    if (existing) {
      const before = existing.settingsJson;
      await ctx.db.delete(existing._id);
      await writeAudit(ctx, {
        tenantId: company._id,
        actorOperatorId: operator._id,
        action: "platform.company_tenets_cleared",
        entityTable: "platformTenetOverrides",
        entityId: company._id,
        beforeJson: before,
        afterJson: "{}",
      });
    }
    return { cleared: true as const };
  },
});

export const listCompanies = query({
  args: {},
  handler: async (ctx) => {
    await requireReadyOperator(ctx);
    const policy = await signupPolicy(ctx);
    const rows = await ctx.db.query("tenants").take(50);
    return {
      companies: rows.map((company) => ({
        id: company._id,
        slug: company.slug,
        name: company.name,
        brandName: company.brandName,
        status: company.status,
        primaryColor: company.primaryColor,
        accentColor: company.accentColor,
        entraDirectoryId: company.entraDirectoryId ?? null,
        primaryContactName: company.primaryContactName ?? null,
        primaryContactEmail: company.primaryContactEmail ?? null,
        kind: company.slug === "local-preview" ? ("preview" as const) : ("customer" as const),
        url: company.slug === "local-preview" ? null : publicCompanyUrl(company.slug, policy.apexDomain),
        createdAt: company.createdAt,
      })),
      capped: rows.length >= 50,
    };
  },
});

export const setCompanyStatus = mutation({
  args: {
    slug: v.string(),
    status: v.union(v.literal("active"), v.literal("suspended")),
  },
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    const company = await companyBySlugUnsafe(ctx, args.slug);
    if (!company) {
      throw itamError("NOT_FOUND", "Company was not found.");
    }
    if (company.slug === "local-preview") {
      throw itamError("BAD_REQUEST", "The localhost preview company is not managed here.");
    }
    if (company.status === "archived" || company.deletionStartedAt) {
      throw itamError("BAD_REQUEST", "This company is archived. Restore it before changing its status.");
    }
    const now = Date.now();
    await ctx.db.patch(company._id, { status: args.status, updatedAt: now });
    await writeAudit(ctx, {
      tenantId: company._id,
      actorOperatorId: operator._id,
      action: args.status === "suspended" ? "platform.company_suspended" : "platform.company_reactivated",
      entityTable: "tenants",
      entityId: company._id,
      beforeJson: JSON.stringify({ status: company.status }),
      afterJson: JSON.stringify({ status: args.status, slug: company.slug }),
    });
    return { slug: company.slug, status: args.status };
  },
});

export const emailSignInAllowed = internalQuery({
  args: { email: v.string() },
  returns: v.object({ allowed: v.boolean(), reason: v.string() }),
  handler: async (ctx, args) => {
    const reason = await platformEmailDecision(ctx, args.email);
    return { allowed: reason === null, reason: reason ?? "" };
  },
});

export const clearTotpForEmail = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const operator = await operatorByEmail(ctx, args.email);
    if (operator) {
      await revokeOperatorSessionFactors(ctx, operator._id);
    }
    if (!operator?.totpVerifiedAt && !operator?.passkeyVerifiedAt) {
      return { cleared: false as const };
    }
    await ctx.db.patch(operator._id, {
      totpVerifiedAt: undefined,
      passkeyVerifiedAt: undefined,
      updatedAt: Date.now(),
    });
    return { cleared: true as const };
  },
});

export const isOperatorSubject = internalQuery({
  args: { betterAuthUserId: v.string(), email: v.optional(v.string()) },
  returns: v.object({ operator: v.boolean() }),
  handler: async (ctx, args) => {
    const bySubject = await operatorBySubject(ctx, args.betterAuthUserId);
    if (bySubject && !bySubject.disabledAt) {
      return { operator: true };
    }
    if (args.email) {
      const byEmail = await operatorByEmail(ctx, args.email);
      if (byEmail && !byEmail.disabledAt) {
        return { operator: true };
      }
    }
    return { operator: false };
  },
});

export const apexDomain = internalQuery({
  args: {},
  returns: v.object({ apexDomain: v.string() }),
  handler: async (ctx) => {
    const policy = await signupPolicy(ctx);
    return { apexDomain: policy.apexDomain };
  },
});

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const PASSKEY_CAP = 8;
const TRANSPORTS = new Set(["usb", "nfc", "ble", "internal", "hybrid"]);

function cleanNickname(value: string | undefined) {
  const name = (value ?? "").trim().replace(/\s+/g, " ");
  const chosen = name || `Passkey ${new Date().toISOString().slice(0, 10)}`;
  if (chosen.length > 40 || /[\u0000-\u001f]/.test(chosen)) {
    throw itamError("BAD_REQUEST", "Passkey nickname must be 1–40 characters.");
  }
  return chosen;
}

function cleanTransports(values: string[] | undefined) {
  if (!values) {
    return undefined;
  }
  const transports = values.filter((value) => TRANSPORTS.has(value)).slice(0, 5);
  return transports.length > 0 ? transports : undefined;
}

async function activePasskeys(ctx: QueryCtx | MutationCtx, operatorId: DocId) {
  const rows = await ctx.db
    .query("platformPasskeys")
    .withIndex("by_operator", (q) => q.eq("operatorId", operatorId))
    .take(PASSKEY_CAP + 1);
  return rows.filter((row) => !row.revokedAt);
}

async function pruneChallenges(ctx: MutationCtx) {
  const rows = await ctx.db.query("platformPasskeyChallenges").take(80);
  const now = Date.now();
  const openAuth: Array<(typeof rows)[number]> = [];
  for (const row of rows) {
    if (row.expiresAt <= now) {
      await ctx.db.delete(row._id);
    } else if (row.purpose === "authenticate") {
      openAuth.push(row);
    }
  }
  openAuth.sort((left, right) => left.expiresAt - right.expiresAt);
  for (const row of openAuth.slice(0, Math.max(0, openAuth.length - 8))) {
    await ctx.db.delete(row._id);
  }
}

type DocId = import("./_generated/dataModel").Id<"platformOperators">;

const passkeyView = v.object({
  id: v.id("platformPasskeys"),
  nickname: v.string(),
  createdAt: v.number(),
  lastUsedAt: v.union(v.number(), v.null()),
  backedUp: v.boolean(),
  discoverable: v.union(v.boolean(), v.null()),
});

export const listPasskeys = query({
  args: {},
  returns: v.object({
    passkeys: v.array(passkeyView),
    suggestAnother: v.boolean(),
  }),
  handler: async (ctx) => {
    const { operator } = await requireReadyOperator(ctx);
    const rows = await activePasskeys(ctx, operator._id);
    return {
      passkeys: rows.map((row) => ({
        id: row._id,
        nickname: row.nickname,
        createdAt: row.createdAt,
        lastUsedAt: row.lastUsedAt ?? null,
        backedUp: row.backedUp,
        discoverable: row.discoverable ?? null,
      })),
      suggestAnother: rows.length < 2,
    };
  },
});

export const beginPasskeyRegistration = mutation({
  args: { origin: v.string(), search: v.optional(v.string()) },
  returns: v.object({
    challenge: v.string(),
    rpId: v.string(),
    userId: v.string(),
    userName: v.string(),
    userDisplayName: v.string(),
    excludeCredentialIds: v.array(v.string()),
    timeoutMs: v.number(),
  }),
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    const ceremony = await ceremonyFor(ctx, args.origin, args.search);
    await pruneChallenges(ctx);
    const existing = await activePasskeys(ctx, operator._id);
    if (existing.length >= PASSKEY_CAP) {
      throw itamError("BAD_REQUEST", "Revoke an old passkey before adding another.");
    }
    const userIdBytes = new TextEncoder().encode(operator._id);
    if (userIdBytes.byteLength > 64) {
      throw itamError("MISCONFIGURED", "Operator id is too long for a passkey user handle.");
    }
    const challenge = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    await ctx.db.insert("platformPasskeyChallenges", {
      challenge,
      purpose: "register",
      operatorId: operator._id,
      rpId: ceremony.rpId,
      origin: ceremony.origin,
      expiresAt: Date.now() + CHALLENGE_TTL_MS,
    });
    return {
      challenge,
      rpId: ceremony.rpId,
      userId: bytesToBase64Url(userIdBytes),
      userName: operator.email,
      userDisplayName: operator.displayName,
      excludeCredentialIds: existing.map((row) => row.credentialId),
      timeoutMs: CHALLENGE_TTL_MS,
    };
  },
});

export const finishPasskeyRegistration = mutation({
  args: {
    clientDataJSON: v.string(),
    attestationObject: v.string(),
    nickname: v.optional(v.string()),
    transports: v.optional(v.array(v.string())),
    discoverable: v.optional(v.boolean()),
  },
  returns: v.object({
    id: v.id("platformPasskeys"),
    nickname: v.string(),
    createdAt: v.number(),
  }),
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    const clientDataJSON = decodeClient(args.clientDataJSON, 4096);
    const attestationObject = decodeClient(args.attestationObject, 12_000);
    const client = readClient(clientDataJSON);
    const challenge = await challengeRow(ctx, client.challenge, "register");
    if (!challenge || challenge.operatorId !== operator._id || client.origin !== challenge.origin) {
      throw itamError("BAD_REQUEST", "Passkey verification failed.");
    }
    let verified;
    try {
      verified = await verifyRegistration({
        clientDataJSON,
        attestationObject,
        expectedChallenge: challenge.challenge,
        expectedOrigin: challenge.origin,
        expectedRpId: challenge.rpId,
      });
    } catch {
      throw itamError("BAD_REQUEST", "Passkey verification failed.");
    }
    const duplicate = await ctx.db
      .query("platformPasskeys")
      .withIndex("by_credential_id", (q) => q.eq("credentialId", verified.credentialId))
      .unique();
    if (duplicate) {
      throw itamError("BAD_REQUEST", "That passkey is already registered.");
    }
    const now = Date.now();
    const nickname = cleanNickname(args.nickname);
    const transports = cleanTransports(args.transports);
    const passkeyId = await ctx.db.insert("platformPasskeys", {
      operatorId: operator._id,
      credentialId: verified.credentialId,
      publicKeyCose: verified.publicKeyCose,
      algorithm: verified.algorithm,
      signCount: verified.signCount,
      nickname,
      aaguid: verified.aaguid,
      backedUp: verified.backedUp,
      ...(args.discoverable !== undefined ? { discoverable: args.discoverable } : {}),
      ...(transports ? { transports } : {}),
      createdAt: now,
    });
    await ctx.db.delete(challenge._id);
    await writeAudit(ctx, {
      actorOperatorId: operator._id,
      action: "platform.passkey_enrolled",
      entityTable: "platformPasskeys",
      entityId: passkeyId,
      afterJson: JSON.stringify({ nickname, backedUp: verified.backedUp }),
    });
    await queueSecurityNotice(ctx, { to: operator.email, event: "passkey_added", detail: nickname });
    return { id: passkeyId, nickname, createdAt: now };
  },
});

export const renamePasskey = mutation({
  args: { passkeyId: v.id("platformPasskeys"), nickname: v.string() },
  returns: v.object({ nickname: v.string() }),
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    const passkey = await ownedPasskey(ctx, operator._id, args.passkeyId);
    const nickname = cleanNickname(args.nickname);
    await ctx.db.patch(passkey._id, { nickname });
    await writeAudit(ctx, {
      actorOperatorId: operator._id,
      action: "platform.passkey_renamed",
      entityTable: "platformPasskeys",
      entityId: passkey._id,
      beforeJson: JSON.stringify({ nickname: passkey.nickname }),
      afterJson: JSON.stringify({ nickname }),
    });
    return { nickname };
  },
});

export const revokePasskey = mutation({
  args: { passkeyId: v.id("platformPasskeys") },
  returns: v.object({ revoked: v.boolean() }),
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    const passkey = await ownedPasskey(ctx, operator._id, args.passkeyId);
    const now = Date.now();
    await ctx.db.patch(passkey._id, { revokedAt: now });
    await writeAudit(ctx, {
      actorOperatorId: operator._id,
      action: "platform.passkey_revoked",
      entityTable: "platformPasskeys",
      entityId: passkey._id,
      afterJson: JSON.stringify({ nickname: passkey.nickname, revoked: true }),
    });
    await queueSecurityNotice(ctx, { to: operator.email, event: "passkey_removed", detail: passkey.nickname });
    return { revoked: true as const };
  },
});

export const beginPasskeyAuthentication = mutation({
  args: { origin: v.string(), search: v.optional(v.string()) },
  returns: v.object({
    challenge: v.string(),
    rpId: v.string(),
    timeoutMs: v.number(),
  }),
  handler: async (ctx, args) => {
    const ceremony = await ceremonyFor(ctx, args.origin, args.search);
    await pruneChallenges(ctx);
    const challenge = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    await ctx.db.insert("platformPasskeyChallenges", {
      challenge,
      purpose: "authenticate",
      rpId: ceremony.rpId,
      origin: ceremony.origin,
      expiresAt: Date.now() + CHALLENGE_TTL_MS,
    });
    return { challenge, rpId: ceremony.rpId, timeoutMs: CHALLENGE_TTL_MS };
  },
});

export const consumePasskeyAssertion = internalMutation({
  args: {
    credentialId: v.string(),
    clientDataJSON: v.string(),
    authenticatorData: v.string(),
    signature: v.string(),
  },
  returns: v.object({ betterAuthUserId: v.string(), email: v.string() }),
  handler: async (ctx, args) => {
    const credentialId = canonicalCredentialId(args.credentialId);
    if (!credentialId) {
      rejectPasskeySignIn();
    }
    const passkey = await ctx.db
      .query("platformPasskeys")
      .withIndex("by_credential_id", (q) => q.eq("credentialId", credentialId))
      .unique();
    if (!passkey || passkey.revokedAt) {
      rejectPasskeySignIn();
    }
    const operator = await ctx.db.get(passkey.operatorId);
    const betterAuthUserId = operator?.betterAuthUserId;
    if (!operator || operator.disabledAt || !operator.totpEnrolled || !betterAuthUserId) {
      rejectPasskeySignIn();
    }
    const parsed = parseAssertion(args);
    if (!parsed) {
      rejectPasskeySignIn();
    }
    const challenge = await challengeRow(ctx, parsed.client.challenge, "authenticate");
    if (!challenge || parsed.client.origin !== challenge.origin) {
      rejectPasskeySignIn();
    }
    const policy = await signupPolicy(ctx);
    const ceremony = resolvePasskeyCeremony({ origin: parsed.client.origin, apexDomain: policy.apexDomain });
    if (!ceremony.ok || ceremony.rpId !== challenge.rpId || ceremony.origin !== challenge.origin) {
      rejectPasskeySignIn();
    }
    const verified = await checkAssertion(parsed, challenge, passkey.publicKeyCose, passkey.signCount);
    if (!verified) {
      rejectPasskeySignIn();
    }
    const now = Date.now();
    await ctx.db.delete(challenge._id);
    await ctx.db.patch(passkey._id, { signCount: verified.signCount, lastUsedAt: now });
    await ctx.db.patch(operator._id, { passkeyVerifiedAt: now, updatedAt: now });
    await writeAudit(ctx, {
      actorOperatorId: operator._id,
      action: "platform.passkey_signed_in",
      entityTable: "platformPasskeys",
      entityId: passkey._id,
      afterJson: JSON.stringify({ nickname: passkey.nickname }),
    });
    return { betterAuthUserId, email: operator.email };
  },
});

/**
 * Called by the passkey HTTP route right after it creates the Better Auth
 * session, so only that new session gets console access. The assertion must
 * have been consumed in the last minute.
 */
export const recordPasskeySession = internalMutation({
  args: { betterAuthUserId: v.string(), sessionId: v.string() },
  returns: v.object({ recorded: v.boolean() }),
  handler: async (ctx, args) => {
    const operator = await operatorBySubject(ctx, args.betterAuthUserId);
    const now = Date.now();
    if (
      !operator ||
      operator.disabledAt ||
      operator.passkeyVerifiedAt === undefined ||
      now - operator.passkeyVerifiedAt > 60_000 ||
      now < operator.passkeyVerifiedAt
    ) {
      return { recorded: false };
    }
    await recordOperatorSessionFactor(ctx, {
      operatorId: operator._id,
      sessionId: args.sessionId,
      method: "passkey",
      now,
    });
    return { recorded: true };
  },
});

function rejectPasskeySignIn(): never {
  throw itamError("FORBIDDEN", "Passkey sign-in failed.");
}

function canonicalCredentialId(value: string) {
  try {
    return bytesToBase64Url(decodeBounded(value, 1024));
  } catch {
    return null;
  }
}

function parseAssertion(args: { clientDataJSON: string; authenticatorData: string; signature: string }) {
  try {
    const clientDataJSON = decodeBounded(args.clientDataJSON, 4096);
    return {
      clientDataJSON,
      authenticatorData: decodeBounded(args.authenticatorData, 1024),
      signature: decodeBounded(args.signature, 1024),
      client: readClientData(clientDataJSON),
    };
  } catch {
    return null;
  }
}

async function checkAssertion(
  parsed: NonNullable<ReturnType<typeof parseAssertion>>,
  challenge: { challenge: string; origin: string; rpId: string },
  publicKeyCose: string,
  storedSignCount: number,
) {
  try {
    return await verifyAssertion({
      clientDataJSON: parsed.clientDataJSON,
      authenticatorData: parsed.authenticatorData,
      signature: parsed.signature,
      expectedChallenge: challenge.challenge,
      expectedOrigin: challenge.origin,
      expectedRpId: challenge.rpId,
      publicKeyCose,
      storedSignCount,
    });
  } catch {
    return null;
  }
}

function decodeClient(value: string, maxChars: number) {
  try {
    return decodeBounded(value, maxChars);
  } catch {
    throw itamError("BAD_REQUEST", "Passkey verification failed.");
  }
}

function readClient(bytes: Uint8Array) {
  try {
    return readClientData(bytes);
  } catch {
    throw itamError("BAD_REQUEST", "Passkey verification failed.");
  }
}

async function ceremonyFor(ctx: QueryCtx | MutationCtx, origin: string, search: string | undefined) {
  const policy = await signupPolicy(ctx);
  const ceremony = resolvePasskeyCeremony({ origin, search: search ?? "", apexDomain: policy.apexDomain });
  if (!ceremony.ok) {
    throw itamError("BAD_REQUEST", "Passkey origin is not allowed.");
  }
  return ceremony;
}

async function challengeRow(
  ctx: QueryCtx | MutationCtx,
  challenge: string,
  purpose: "register" | "authenticate",
) {
  let normalized = "";
  try {
    normalized = bytesToBase64Url(decodeBounded(challenge, 200));
  } catch {
    return null;
  }
  const row = await ctx.db
    .query("platformPasskeyChallenges")
    .withIndex("by_challenge", (q) => q.eq("challenge", normalized))
    .unique();
  if (!row || row.purpose !== purpose || row.expiresAt <= Date.now()) {
    return null;
  }
  return row;
}

async function ownedPasskey(
  ctx: QueryCtx | MutationCtx,
  operatorId: DocId,
  passkeyId: import("./_generated/dataModel").Id<"platformPasskeys">,
) {
  const passkey = await ctx.db.get(passkeyId);
  if (!passkey || passkey.operatorId !== operatorId || passkey.revokedAt) {
    throw itamError("NOT_FOUND", "Passkey was not found.");
  }
  return passkey;
}

export async function companyBySlugUnsafe(ctx: QueryCtx | MutationCtx, slug: string) {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  return await ctx.db
    .query("tenants")
    .withIndex("by_slug", (q) => q.eq("slug", normalized))
    .unique();
}

/** Signs this operator out everywhere except the current session, and locks the console on them. */
export const signOutOtherSessions = mutation({
  args: {},
  returns: v.object({ ended: v.number() }),
  handler: async (ctx) => {
    const { operator, sessionId } = await requireReadyOperator(ctx);
    if (!sessionId || !operator.betterAuthUserId) {
      throw itamError("BAD_REQUEST", "Sign in again, then try once more.");
    }
    const result = await endOtherSessions(ctx, operator.betterAuthUserId, sessionId);
    const factors = await ctx.db
      .query("operatorSessionFactors")
      .withIndex("by_operator", (q) => q.eq("operatorId", operator._id))
      .take(200);
    for (const factor of factors) {
      if (factor.sessionId !== sessionId) {
        await ctx.db.delete(factor._id);
      }
    }
    await writeAudit(ctx, {
      actorOperatorId: operator._id,
      action: "platform.other_sessions_ended",
      entityTable: "platformOperators",
      entityId: operator._id,
      afterJson: JSON.stringify({ ended: result.ended, complete: result.complete }),
    });
    return { ended: result.ended };
  },
});
