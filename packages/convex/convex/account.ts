import { bytesToBase64Url, PRODUCT_NAME, resolveCompanyPasskeyCeremony } from "@itam/shared";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireActor } from "./lib/access";
import { attemptLockedUntil, clearAttemptWindow, noteAllowedFailure } from "./lib/attemptWindow";
import { writeAudit } from "./lib/audit";
import { queueSecurityNotice } from "./lib/email/notices";
import { companyBySlug, isDemoCompany } from "./lib/company";
import { itamError } from "./lib/errors";
import { generateRecoveryCodes, hashRecoveryCode, hashRecoveryCodes, looksLikeRecoveryCode } from "./lib/recoveryCodes";
import { passwordSignInEnabled } from "./lib/sso";
import { signupPolicy } from "./lib/tenets";
import { generateTotpSecret, otpauthUrl, totpCounterFresh, totpMatchCounter } from "./lib/totp";
import { decodeBounded, readClientData, verifyAssertion, verifyRegistration } from "./lib/webauthn";
import { openSecret, sealSecret } from "./lib/secretBox";
import { endOtherSessions } from "./lib/authCleanup";
import { identitySessionId } from "./lib/platformAuth";

/**
 * Self-service account security for company password users: two-step
 * verification (authenticator app plus recovery codes), passkeys, and the
 * activity list. Entra users manage all of this in Microsoft, so every
 * mutation here refuses a user without an active company credential.
 *
 * Mutations that check a code return a status instead of throwing on a wrong
 * code, so the failure stamp that drives the backoff is committed.
 */

type Ctx = QueryCtx | MutationCtx;

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const PASSKEY_CAP = 10;
const OPEN_AUTH_CHALLENGE_CAP = 200;
const TRANSPORTS = new Set(["usb", "nfc", "ble", "internal", "hybrid"]);
const SSO_MANAGED = "Your company signs in with Microsoft. Change password and verification settings there.";

async function passwordCredential(ctx: Ctx, user: Doc<"users">, company: Doc<"tenants">) {
  if (company.status !== "active" || !passwordSignInEnabled(company)) {
    return null;
  }
  const cred = await ctx.db
    .query("companyCredentials")
    .withIndex("by_user", (q) => q.eq("userId", user._id))
    .unique();
  if (!cred || cred.disabledAt || cred.tenantId !== company._id) {
    return null;
  }
  return cred;
}

async function requirePasswordUser(ctx: Ctx) {
  const actor = await requireActor(ctx);
  const cred = await passwordCredential(ctx, actor.user, actor.company);
  if (!cred) {
    throw itamError("FORBIDDEN", SSO_MANAGED);
  }
  return { actor, cred };
}

function codeKey(userId: Id<"users">) {
  return `company-second-factor:${userId}`;
}

/**
 * Checks an authenticator code or an unused recovery code. A matched
 * recovery code is removed in the same transaction, so it works once.
 */
async function matchSecondFactor(ctx: MutationCtx, cred: Doc<"companyCredentials">, code: string, now: number) {
  if (!cred.totpSecret || !cred.totpEnrolledAt) {
    return null;
  }
  const trimmed = code.trim();
  if (trimmed.length === 0 || trimmed.length > 40) {
    return null;
  }
  if (looksLikeRecoveryCode(trimmed)) {
    const hash = await hashRecoveryCode(trimmed);
    const hashes = cred.recoveryCodeHashes ?? [];
    if (!hashes.includes(hash)) {
      return null;
    }
    await ctx.db.patch(cred._id, { recoveryCodeHashes: hashes.filter((value) => value !== hash), updatedAt: now });
    return "recovery" as const;
  }
  const counter = await totpMatchCounter(openSecret(cred.totpSecret, "totp", cred.tenantId), trimmed, now);
  // Each code works once: a code at or below the last accepted step is a replay.
  if (!totpCounterFresh(counter, cred.totpLastCounter)) {
    return null;
  }
  await ctx.db.patch(cred._id, { totpLastCounter: counter ?? undefined, updatedAt: now });
  return "totp" as const;
}

const codeResult = v.object({
  status: v.union(v.literal("ok"), v.literal("mismatch"), v.literal("locked")),
  retryAt: v.union(v.number(), v.null()),
  recoveryCodes: v.array(v.string()),
});

/** Gate, check and record one code attempt for the signed-in user. */
async function attemptCode(ctx: MutationCtx, userId: Id<"users">, cred: Doc<"companyCredentials">, code: string) {
  const now = Date.now();
  const key = codeKey(userId);
  const locked = await attemptLockedUntil(ctx, key, now);
  if (locked) {
    return { status: "locked" as const, retryAt: locked, recoveryCodes: [] as string[] };
  }
  const matched = await matchSecondFactor(ctx, cred, code, now);
  if (!matched) {
    const noted = await noteAllowedFailure(ctx, key, now);
    return { status: "mismatch" as const, retryAt: noted.until ?? null, recoveryCodes: [] as string[] };
  }
  await clearAttemptWindow(ctx, key);
  return { status: "ok" as const, retryAt: null, recoveryCodes: [] as string[], matched };
}

const passkeyView = v.object({
  id: v.id("companyPasskeys"),
  nickname: v.string(),
  createdAt: v.number(),
  lastUsedAt: v.union(v.number(), v.null()),
  backedUp: v.boolean(),
});

async function activePasskeys(ctx: Ctx, userId: Id<"users">) {
  const rows = await ctx.db
    .query("companyPasskeys")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(PASSKEY_CAP * 4);
  return rows.filter((row) => !row.revokedAt);
}

// --- Overview ---

export const getMySecurity = query({
  args: {},
  returns: v.object({
    passwordUser: v.boolean(),
    email: v.union(v.string(), v.null()),
    passwordSetAt: v.union(v.number(), v.null()),
    /** When the password user's email was confirmed; null means reset links are not sent to it. */
    emailVerifiedAt: v.union(v.number(), v.null()),
    lastSignInAt: v.union(v.number(), v.null()),
    totpEnabledAt: v.union(v.number(), v.null()),
    recoveryCodesLeft: v.number(),
    passkeys: v.array(passkeyView),
  }),
  handler: async (ctx) => {
    const actor = await requireActor(ctx);
    const cred = await passwordCredential(ctx, actor.user, actor.company);
    if (!cred) {
      return {
        passwordUser: false,
        email: actor.user.email ?? null,
        passwordSetAt: null,
        emailVerifiedAt: null,
        lastSignInAt: actor.user.lastSignInAt ?? null,
        totpEnabledAt: null,
        recoveryCodesLeft: 0,
        passkeys: [],
      };
    }
    const passkeys = await activePasskeys(ctx, actor.user._id);
    return {
      passwordUser: true,
      email: cred.email,
      passwordSetAt: cred.passwordSetAt,
      emailVerifiedAt: cred.emailVerifiedAt ?? null,
      lastSignInAt: actor.user.lastSignInAt ?? null,
      totpEnabledAt: cred.totpEnrolledAt ?? null,
      recoveryCodesLeft: cred.totpEnrolledAt ? (cred.recoveryCodeHashes?.length ?? 0) : 0,
      passkeys: passkeys.map((row) => ({
        id: row._id,
        nickname: row.nickname,
        createdAt: row.createdAt,
        lastUsedAt: row.lastUsedAt ?? null,
        backedUp: row.backedUp,
      })),
    };
  },
});

const ACTIVITY_ACTIONS = new Set([
  "auth.company_signed_in",
  "auth.company_password_changed",
  "company_user.password_reset",
  "auth.company_totp_enabled",
  "auth.company_totp_disabled",
  "auth.company_recovery_codes_regenerated",
  "auth.company_passkey_added",
  "auth.company_passkey_removed",
  "auth.other_sessions_ended",
  "auth.password_reset_completed",
  "auth.invite_accepted",
  "auth.email_verified",
]);

/** The signed-in user's recent sign-ins and security changes (newest first). */
export const myRecentActivity = query({
  args: {},
  returns: v.array(
    v.object({
      id: v.id("auditEvents"),
      action: v.string(),
      createdAt: v.number(),
      method: v.union(v.string(), v.null()),
      byAdmin: v.boolean(),
    }),
  ),
  handler: async (ctx) => {
    const actor = await requireActor(ctx);
    const own = await ctx.db
      .query("auditEvents")
      .withIndex("by_actor", (q) => q.eq("actorUserId", actor.user._id))
      .order("desc")
      .take(80);
    // Admin resets are recorded with the admin as actor and this user as entity.
    const aboutMe = await ctx.db
      .query("auditEvents")
      .withIndex("by_company_and_entity", (q) =>
        q.eq("tenantId", actor.company._id).eq("entityTable", "users").eq("entityId", actor.user._id),
      )
      .order("desc")
      .take(40);
    const seen = new Set<string>();
    const rows = [...own, ...aboutMe]
      .filter((row) => {
        if (seen.has(row._id) || !ACTIVITY_ACTIONS.has(row.action)) {
          return false;
        }
        seen.add(row._id);
        return true;
      })
      .sort((left, right) => right.createdAt - left.createdAt)
      .slice(0, 12);
    return rows.map((row) => {
      let method: string | null = null;
      if (row.metadataJson) {
        try {
          const parsed = JSON.parse(row.metadataJson) as { method?: unknown };
          method = typeof parsed.method === "string" ? parsed.method.slice(0, 20) : null;
        } catch {
          method = null;
        }
      }
      return {
        id: row._id,
        action: row.action,
        createdAt: row.createdAt,
        method,
        byAdmin: row.actorUserId !== actor.user._id,
      };
    });
  },
});

// --- Two-step verification (authenticator app) ---

export const beginTotpEnrollment = mutation({
  args: {},
  returns: v.object({ secret: v.string(), otpauthUrl: v.string() }),
  handler: async (ctx) => {
    const { actor, cred } = await requirePasswordUser(ctx);
    if (cred.totpEnrolledAt) {
      throw itamError("BAD_REQUEST", "Two-step verification is already on. Turn it off first to switch apps.");
    }
    const secret = generateTotpSecret();
    await ctx.db.patch(cred._id, { totpSecret: sealSecret(secret, "totp", cred.tenantId), updatedAt: Date.now() });
    return {
      secret,
      otpauthUrl: otpauthUrl(cred.email, secret, `${PRODUCT_NAME} ${actor.company.slug}`),
    };
  },
});

export const confirmTotpEnrollment = mutation({
  args: { code: v.string() },
  returns: codeResult,
  handler: async (ctx, args) => {
    const { actor, cred } = await requirePasswordUser(ctx);
    if (cred.totpEnrolledAt) {
      throw itamError("BAD_REQUEST", "Two-step verification is already on.");
    }
    if (!cred.totpSecret) {
      throw itamError("BAD_REQUEST", "Start setup again.");
    }
    const now = Date.now();
    const key = codeKey(actor.user._id);
    const locked = await attemptLockedUntil(ctx, key, now);
    if (locked) {
      return { status: "locked" as const, retryAt: locked, recoveryCodes: [] };
    }
    const counter = await totpMatchCounter(openSecret(cred.totpSecret, "totp", cred.tenantId), args.code, now);
    if (counter === null) {
      const noted = await noteAllowedFailure(ctx, key, now);
      return { status: "mismatch" as const, retryAt: noted.until ?? null, recoveryCodes: [] };
    }
    await clearAttemptWindow(ctx, key);
    const codes = generateRecoveryCodes();
    await ctx.db.patch(cred._id, {
      totpEnrolledAt: now,
      totpLastCounter: counter,
      recoveryCodeHashes: await hashRecoveryCodes(codes),
      updatedAt: now,
    });
    await writeAudit(ctx, {
      tenantId: actor.company._id,
      actorUserId: actor.user._id,
      action: "auth.company_totp_enabled",
      entityTable: "users",
      entityId: actor.user._id,
    });
    await queueSecurityNotice(ctx, { to: cred.email, event: "two_step_enabled", tenantId: actor.company._id });
    return { status: "ok" as const, retryAt: null, recoveryCodes: codes };
  },
});

export const disableTotp = mutation({
  args: { code: v.string() },
  returns: codeResult,
  handler: async (ctx, args) => {
    const { actor, cred } = await requirePasswordUser(ctx);
    if (!cred.totpEnrolledAt) {
      return { status: "ok" as const, retryAt: null, recoveryCodes: [] };
    }
    const attempt = await attemptCode(ctx, actor.user._id, cred, args.code);
    if (attempt.status !== "ok") {
      return { status: attempt.status, retryAt: attempt.retryAt, recoveryCodes: [] };
    }
    const now = Date.now();
    await ctx.db.patch(cred._id, {
      totpSecret: undefined,
      totpEnrolledAt: undefined,
      totpLastCounter: undefined,
      recoveryCodeHashes: undefined,
      updatedAt: now,
    });
    await writeAudit(ctx, {
      tenantId: actor.company._id,
      actorUserId: actor.user._id,
      action: "auth.company_totp_disabled",
      entityTable: "users",
      entityId: actor.user._id,
      metadataJson: JSON.stringify({ method: attempt.matched }),
    });
    await queueSecurityNotice(ctx, { to: cred.email, event: "two_step_disabled", tenantId: actor.company._id });
    return { status: "ok" as const, retryAt: null, recoveryCodes: [] };
  },
});

export const regenerateRecoveryCodes = mutation({
  args: { code: v.string() },
  returns: codeResult,
  handler: async (ctx, args) => {
    const { actor, cred } = await requirePasswordUser(ctx);
    if (!cred.totpEnrolledAt) {
      throw itamError("BAD_REQUEST", "Turn on two-step verification first.");
    }
    const attempt = await attemptCode(ctx, actor.user._id, cred, args.code);
    if (attempt.status !== "ok") {
      return { status: attempt.status, retryAt: attempt.retryAt, recoveryCodes: [] };
    }
    const codes = generateRecoveryCodes();
    await ctx.db.patch(cred._id, { recoveryCodeHashes: await hashRecoveryCodes(codes), updatedAt: Date.now() });
    await writeAudit(ctx, {
      tenantId: actor.company._id,
      actorUserId: actor.user._id,
      action: "auth.company_recovery_codes_regenerated",
      entityTable: "users",
      entityId: actor.user._id,
    });
    await queueSecurityNotice(ctx, { to: cred.email, event: "recovery_codes_regenerated", tenantId: actor.company._id });
    return { status: "ok" as const, retryAt: null, recoveryCodes: codes };
  },
});

// --- Password sign-in second step (called only by the Better Auth plugin) ---

export const verifySignInSecondFactor = internalMutation({
  args: { slug: v.string(), email: v.string(), code: v.string(), nowMs: v.optional(v.number()) },
  returns: v.object({
    status: v.union(v.literal("ok"), v.literal("mismatch"), v.literal("locked"), v.literal("unavailable")),
    retryAt: v.union(v.number(), v.null()),
    method: v.union(v.literal("totp"), v.literal("recovery"), v.null()),
  }),
  handler: async (ctx, args) => {
    const now = args.nowMs ?? Date.now();
    const company = await companyBySlug(ctx, args.slug);
    if (!company || company.status !== "active" || !passwordSignInEnabled(company)) {
      return { status: "unavailable" as const, retryAt: null, method: null };
    }
    const cred = await ctx.db
      .query("companyCredentials")
      .withIndex("by_company_and_email", (q) => q.eq("tenantId", company._id).eq("email", args.email.trim().toLowerCase()))
      .unique();
    if (!cred || cred.disabledAt) {
      return { status: "unavailable" as const, retryAt: null, method: null };
    }
    if (!cred.totpEnrolledAt) {
      // Turned off since the password step: nothing more to ask.
      return { status: "ok" as const, retryAt: null, method: null };
    }
    const key = codeKey(cred.userId);
    const locked = await attemptLockedUntil(ctx, key, now);
    if (locked) {
      return { status: "locked" as const, retryAt: locked, method: null };
    }
    const matched = await matchSecondFactor(ctx, cred, args.code, now);
    if (!matched) {
      const noted = await noteAllowedFailure(ctx, key, now);
      if (noted.shouldAudit) {
        await writeAudit(ctx, {
          tenantId: cred.tenantId,
          action: "auth.company_sign_in_locked",
          entityTable: "users",
          entityId: cred.userId,
          metadataJson: JSON.stringify({ step: "second_factor", retryAt: noted.until ?? null }),
        });
      }
      return { status: "mismatch" as const, retryAt: noted.until ?? null, method: null };
    }
    await clearAttemptWindow(ctx, key);
    return { status: "ok" as const, retryAt: null, method: matched };
  },
});

// --- Passkeys ---

function cleanNickname(value: string | undefined) {
  const name = (value ?? "").trim().replace(/\s+/g, " ");
  const chosen = name || `Passkey ${new Date().toISOString().slice(0, 10)}`;
  if (chosen.length > 40 || /[\u0000-\u001f]/.test(chosen)) {
    throw itamError("BAD_REQUEST", "Passkey name must be 1–40 characters.");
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

async function ceremonyFor(ctx: Ctx, origin: string, search: string | undefined) {
  const policy = await signupPolicy(ctx);
  const ceremony = resolveCompanyPasskeyCeremony({ origin, search: search ?? "", apexDomain: policy.apexDomain });
  if (!ceremony.ok) {
    throw itamError("BAD_REQUEST", "Passkeys are not available on this address. Open Nidus on its usual address and try again.");
  }
  return ceremony;
}

async function pruneChallenges(ctx: MutationCtx) {
  const now = Date.now();
  const rows = await ctx.db.query("companyPasskeyChallenges").take(OPEN_AUTH_CHALLENGE_CAP + 50);
  const openAuth: Array<Doc<"companyPasskeyChallenges">> = [];
  for (const row of rows) {
    if (row.expiresAt <= now) {
      await ctx.db.delete(row._id);
    } else if (row.purpose === "authenticate") {
      openAuth.push(row);
    }
  }
  openAuth.sort((left, right) => left.expiresAt - right.expiresAt);
  for (const row of openAuth.slice(0, Math.max(0, openAuth.length - OPEN_AUTH_CHALLENGE_CAP))) {
    await ctx.db.delete(row._id);
  }
}

async function challengeRow(ctx: Ctx, challenge: string, purpose: "register" | "authenticate") {
  let normalized = "";
  try {
    normalized = bytesToBase64Url(decodeBounded(challenge, 200));
  } catch {
    return null;
  }
  const row = await ctx.db
    .query("companyPasskeyChallenges")
    .withIndex("by_challenge", (q) => q.eq("challenge", normalized))
    .unique();
  if (!row || row.purpose !== purpose || row.expiresAt <= Date.now()) {
    return null;
  }
  return row;
}

function passkeyFailed(): never {
  throw itamError("BAD_REQUEST", "Passkey verification failed.");
}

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
    const { actor, cred } = await requirePasswordUser(ctx);
    const ceremony = await ceremonyFor(ctx, args.origin, args.search);
    await pruneChallenges(ctx);
    const existing = await activePasskeys(ctx, actor.user._id);
    if (existing.length >= PASSKEY_CAP) {
      throw itamError("BAD_REQUEST", "Remove an old passkey before adding another.");
    }
    const userIdBytes = new TextEncoder().encode(actor.user._id);
    if (userIdBytes.byteLength > 64) {
      throw itamError("MISCONFIGURED", "User id is too long for a passkey user handle.");
    }
    const challenge = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    await ctx.db.insert("companyPasskeyChallenges", {
      challenge,
      purpose: "register",
      userId: actor.user._id,
      rpId: ceremony.rpId,
      origin: ceremony.origin,
      expiresAt: Date.now() + CHALLENGE_TTL_MS,
    });
    return {
      challenge,
      rpId: ceremony.rpId,
      userId: bytesToBase64Url(userIdBytes),
      // The company in the name tells two companies' passkeys apart in the picker.
      userName: `${cred.email} (${actor.company.slug})`,
      userDisplayName: actor.user.displayName,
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
  returns: v.object({ id: v.id("companyPasskeys"), nickname: v.string() }),
  handler: async (ctx, args) => {
    const { actor } = await requirePasswordUser(ctx);
    let clientDataJSON: Uint8Array;
    let attestationObject: Uint8Array;
    let client: ReturnType<typeof readClientData>;
    try {
      clientDataJSON = decodeBounded(args.clientDataJSON, 4096);
      attestationObject = decodeBounded(args.attestationObject, 12_000);
      client = readClientData(clientDataJSON);
    } catch {
      passkeyFailed();
    }
    const challenge = await challengeRow(ctx, client.challenge, "register");
    if (!challenge || challenge.userId !== actor.user._id || client.origin !== challenge.origin) {
      passkeyFailed();
    }
    let verified: Awaited<ReturnType<typeof verifyRegistration>>;
    try {
      verified = await verifyRegistration({
        clientDataJSON,
        attestationObject,
        expectedChallenge: challenge.challenge,
        expectedOrigin: challenge.origin,
        expectedRpId: challenge.rpId,
      });
    } catch {
      passkeyFailed();
    }
    const duplicate = await ctx.db
      .query("companyPasskeys")
      .withIndex("by_credential_id", (q) => q.eq("credentialId", verified.credentialId))
      .unique();
    if (duplicate) {
      throw itamError("BAD_REQUEST", "That passkey is already registered.");
    }
    const nickname = cleanNickname(args.nickname);
    const transports = cleanTransports(args.transports);
    const passkeyId = await ctx.db.insert("companyPasskeys", {
      tenantId: actor.company._id,
      userId: actor.user._id,
      credentialId: verified.credentialId,
      publicKeyCose: verified.publicKeyCose,
      algorithm: verified.algorithm,
      signCount: verified.signCount,
      nickname,
      aaguid: verified.aaguid,
      backedUp: verified.backedUp,
      ...(args.discoverable !== undefined ? { discoverable: args.discoverable } : {}),
      ...(transports ? { transports } : {}),
      createdAt: Date.now(),
    });
    await ctx.db.delete(challenge._id);
    await writeAudit(ctx, {
      tenantId: actor.company._id,
      actorUserId: actor.user._id,
      action: "auth.company_passkey_added",
      entityTable: "users",
      entityId: actor.user._id,
      afterJson: JSON.stringify({ nickname, backedUp: verified.backedUp }),
    });
    await queueSecurityNotice(ctx, { to: actor.user.email, event: "passkey_added", tenantId: actor.company._id, detail: nickname });
    return { id: passkeyId, nickname };
  },
});

async function ownedPasskey(ctx: Ctx, userId: Id<"users">, passkeyId: Id<"companyPasskeys">) {
  const passkey = await ctx.db.get(passkeyId);
  if (!passkey || passkey.userId !== userId || passkey.revokedAt) {
    throw itamError("NOT_FOUND", "Passkey was not found.");
  }
  return passkey;
}

export const renamePasskey = mutation({
  args: { passkeyId: v.id("companyPasskeys"), nickname: v.string() },
  returns: v.object({ nickname: v.string() }),
  handler: async (ctx, args) => {
    const { actor } = await requirePasswordUser(ctx);
    const passkey = await ownedPasskey(ctx, actor.user._id, args.passkeyId);
    const nickname = cleanNickname(args.nickname);
    await ctx.db.patch(passkey._id, { nickname });
    return { nickname };
  },
});

export const removePasskey = mutation({
  args: { passkeyId: v.id("companyPasskeys") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { actor } = await requirePasswordUser(ctx);
    const passkey = await ownedPasskey(ctx, actor.user._id, args.passkeyId);
    await ctx.db.patch(passkey._id, { revokedAt: Date.now() });
    await writeAudit(ctx, {
      tenantId: actor.company._id,
      actorUserId: actor.user._id,
      action: "auth.company_passkey_removed",
      entityTable: "users",
      entityId: actor.user._id,
      afterJson: JSON.stringify({ nickname: passkey.nickname }),
    });
    await queueSecurityNotice(ctx, { to: actor.user.email, event: "passkey_removed", tenantId: actor.company._id, detail: passkey.nickname });
    return null;
  },
});

/** Public: starts a passkey sign-in on a company sign-in page. */
export const beginPasskeyAuthentication = mutation({
  args: { origin: v.string(), search: v.optional(v.string()) },
  returns: v.object({ challenge: v.string(), rpId: v.string(), timeoutMs: v.number() }),
  handler: async (ctx, args) => {
    const ceremony = await ceremonyFor(ctx, args.origin, args.search);
    await pruneChallenges(ctx);
    const challenge = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    await ctx.db.insert("companyPasskeyChallenges", {
      challenge,
      purpose: "authenticate",
      rpId: ceremony.rpId,
      origin: ceremony.origin,
      expiresAt: Date.now() + CHALLENGE_TTL_MS,
    });
    return { challenge, rpId: ceremony.rpId, timeoutMs: CHALLENGE_TTL_MS };
  },
});

function rejectPasskeySignIn(): never {
  throw itamError("FORBIDDEN", "Passkey sign-in failed.");
}

/**
 * Called only by the Better Auth plugin. Verifies the assertion and that the
 * passkey belongs to an active password user of the company this request is
 * for, then returns the Better Auth user to create a session for.
 */
export const consumePasskeyAssertion = internalMutation({
  args: {
    slug: v.string(),
    credentialId: v.string(),
    clientDataJSON: v.string(),
    authenticatorData: v.string(),
    signature: v.string(),
  },
  returns: v.object({ betterAuthUserId: v.string(), mustChangePassword: v.boolean() }),
  handler: async (ctx, args) => {
    let credentialId = "";
    try {
      credentialId = bytesToBase64Url(decodeBounded(args.credentialId, 1024));
    } catch {
      rejectPasskeySignIn();
    }
    const passkey = await ctx.db
      .query("companyPasskeys")
      .withIndex("by_credential_id", (q) => q.eq("credentialId", credentialId))
      .unique();
    if (!passkey || passkey.revokedAt) {
      rejectPasskeySignIn();
    }
    const company = await ctx.db.get(passkey.tenantId);
    if (!company || company.slug !== args.slug.trim().toLowerCase()) {
      rejectPasskeySignIn();
    }
    const user = await ctx.db.get(passkey.userId);
    if (!user || user.tenantId !== company._id || user.isArchived || !user.accountEnabled) {
      rejectPasskeySignIn();
    }
    if (user.betterAuthUserId.startsWith("pending:")) {
      rejectPasskeySignIn();
    }
    const cred = await passwordCredential(ctx, user, company);
    if (!cred) {
      rejectPasskeySignIn();
    }
    let parsed;
    try {
      const clientDataJSON = decodeBounded(args.clientDataJSON, 4096);
      parsed = {
        clientDataJSON,
        authenticatorData: decodeBounded(args.authenticatorData, 1024),
        signature: decodeBounded(args.signature, 1024),
        client: readClientData(clientDataJSON),
      };
    } catch {
      rejectPasskeySignIn();
    }
    const challenge = await challengeRow(ctx, parsed.client.challenge, "authenticate");
    if (!challenge || parsed.client.origin !== challenge.origin) {
      rejectPasskeySignIn();
    }
    const policy = await signupPolicy(ctx);
    const ceremony = resolveCompanyPasskeyCeremony({ origin: parsed.client.origin, apexDomain: policy.apexDomain });
    if (!ceremony.ok || ceremony.rpId !== challenge.rpId || ceremony.origin !== challenge.origin) {
      rejectPasskeySignIn();
    }
    let verified: Awaited<ReturnType<typeof verifyAssertion>>;
    try {
      verified = await verifyAssertion({
        clientDataJSON: parsed.clientDataJSON,
        authenticatorData: parsed.authenticatorData,
        signature: parsed.signature,
        expectedChallenge: challenge.challenge,
        expectedOrigin: challenge.origin,
        expectedRpId: challenge.rpId,
        publicKeyCose: passkey.publicKeyCose,
        storedSignCount: passkey.signCount,
      });
    } catch {
      rejectPasskeySignIn();
    }
    const now = Date.now();
    await ctx.db.delete(challenge._id);
    await ctx.db.patch(passkey._id, { signCount: verified.signCount, lastUsedAt: now });
    await ctx.db.patch(user._id, { lastMembershipSyncAt: now, lastSignInAt: now, membershipSyncError: undefined, updatedAt: now });
    await writeAudit(ctx, {
      tenantId: company._id,
      actorUserId: user._id,
      action: "auth.company_signed_in",
      entityTable: "users",
      entityId: user._id,
      metadataJson: JSON.stringify({ method: "passkey" }),
    });
    return { betterAuthUserId: user.betterAuthUserId, mustChangePassword: cred.mustChangePassword === true };
  },
});

/**
 * Signs this person out everywhere except the device making the request
 * (Profile → Security). Works for Microsoft and password users alike: it ends
 * Nidus sessions, not the Microsoft account.
 */
export const signOutOtherSessions = mutation({
  args: {},
  returns: v.object({ ended: v.number() }),
  handler: async (ctx) => {
    const actor = await requireActor(ctx);
    if (isDemoCompany(actor.company)) {
      throw itamError("FORBIDDEN", "Everyone in the demo shares this account, so it cannot sign the others out.");
    }
    const current = identitySessionId(await ctx.auth.getUserIdentity());
    if (!current) {
      throw itamError("BAD_REQUEST", "Sign in again, then try once more.");
    }
    const result = await endOtherSessions(ctx, actor.user.betterAuthUserId, current);
    await writeAudit(ctx, {
      tenantId: actor.company._id,
      actorUserId: actor.user._id,
      action: "auth.other_sessions_ended",
      entityTable: "users",
      entityId: actor.user._id,
      metadataJson: JSON.stringify({ ended: result.ended, complete: result.complete }),
    });
    return { ended: result.ended };
  },
});
