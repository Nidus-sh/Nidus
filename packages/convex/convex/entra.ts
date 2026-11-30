import { isEntraGuid, isOrganizationTenantId, PRODUCT_NAME } from "@itam/shared";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { action } from "./_generated/server";
import { authComponent, createAuth } from "./auth";
import { INVALID_ENTRA_SETTINGS_MESSAGE } from "./lib/entraSettings";
import { localAdminRefreshPlan } from "./lib/localDevBypass";
import { outboundFetch } from "./lib/outbound";

const GRAPH_MEMBER_OBJECTS = "https://graph.microsoft.com/v1.0/me/getMemberObjects";
const NO_TENANT_MESSAGE = "This deployment has no organization tenant id configured.";
const GRAPH_ME = "https://graph.microsoft.com/v1.0/me?$select=id,displayName,userPrincipalName,mail";

export const refreshMyAccess = action({
  args: {},
  returns: v.object({
    status: v.union(v.literal("synced"), v.literal("denied"), v.literal("error")),
    roleCount: v.number(),
    message: v.string(),
  }),
  handler: async (ctx): Promise<{
    status: "synced" | "denied" | "error";
    roleCount: number;
    message: string;
  }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return {
        status: "error" as const,
        roleCount: 0,
        message: "Sign in required.",
      };
    }

    const operator = await ctx.runQuery(internal.platform.isOperatorSubject, {
      betterAuthUserId: identity.subject,
      email: identity.email ?? undefined,
    });
    if (operator.operator) {
      return {
        status: "denied" as const,
        roleCount: 0,
        message: "Platform operators are not company users. Use the operator console.",
      };
    }

    if (localAdminRefreshPlan(identity) === "local") {
      try {
        const synced: { roleCount: number } = await ctx.runMutation(internal.authz.ensureLocalAdmin, {
          betterAuthUserId: identity.subject,
          email: identity.email ?? "",
        });
        return {
          status: "synced" as const,
          roleCount: synced.roleCount,
          message: "Signed in as the local preview admin. Microsoft Graph was not called.",
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Local preview sign-in failed.";
        return { status: "error" as const, roleCount: 0, message: message.slice(0, 300) };
      }
    }

    const passwordAccess = await ctx.runQuery(internal.companyUsers.passwordAccess, {
      betterAuthUserId: identity.subject,
    });
    if (passwordAccess.isPasswordUser) {
      const touched = await ctx.runMutation(internal.companyUsers.touchPasswordAccess, {
        betterAuthUserId: identity.subject,
      });
      return {
        status: touched.roleCount > 0 ? ("synced" as const) : ("denied" as const),
        roleCount: touched.roleCount,
        message:
          touched.roleCount > 0
            ? "Signed in with email and password for this company."
            : "Signed in, but no role is assigned yet. Ask a company admin to assign one.",
      };
    }

    const effectiveTenant = await ctx.runQuery(internal.entraConfig.readEffectiveTenant, {
      betterAuthUserId: identity.subject,
    });
    if (effectiveTenant.status === "invalid") {
      await ctx.runMutation(internal.authz.recordDirectoryFailure, {
        betterAuthUserId: identity.subject,
        displayName: identity.name,
        email: identity.email,
        message: INVALID_ENTRA_SETTINGS_MESSAGE,
        revoke: false,
      });
      return {
        status: "error" as const,
        roleCount: 0,
        message: INVALID_ENTRA_SETTINGS_MESSAGE,
      };
    }
    if (effectiveTenant.status === "missing") {
      await ctx.runMutation(internal.authz.recordDirectoryFailure, {
        betterAuthUserId: identity.subject,
        displayName: identity.name,
        email: identity.email,
        message: NO_TENANT_MESSAGE,
        revoke: false,
      });
      return { status: "error" as const, roleCount: 0, message: NO_TENANT_MESSAGE };
    }

    try {
      const { auth, headers } = await authComponent.getAuth(createAuth, ctx);
      // Better Auth 1.7 selects a token by its account row id, not by provider.
      const microsoftAccount = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
        model: "account",
        where: [
          { field: "userId", operator: "eq", value: identity.subject },
          { field: "providerId", operator: "eq", value: "microsoft" },
        ],
      })) as { _id: string } | null;
      if (!microsoftAccount) {
        throw new Error("Microsoft account is not linked to this sign-in.");
      }
      const tokenResult = await auth.api.getAccessToken({
        body: { accountId: microsoftAccount._id, userId: identity.subject },
        headers,
      });
      const accessToken = readToken(tokenResult);
      if (!accessToken) {
        throw new Error("Microsoft access token is missing.");
      }
      const idToken = readIdToken(tokenResult);
      const accessClaims = decodeJwtPayload(accessToken);
      const profileClaims = idToken ? decodeJwtPayload(idToken) : accessClaims;

      let tenantId = effectiveTenant.tenantId ?? "";
      if (effectiveTenant.status === "unlinked") {
        // First Microsoft sign-in: find the company from the token directory.
        const resolved = await ctx.runQuery(internal.entraConfig.resolveSignInDirectory, {
          tid: readString(accessClaims.tid) ?? "",
        });
        if (resolved.status !== "ready") {
          await ctx.runMutation(internal.authz.recordDirectoryFailure, {
            betterAuthUserId: identity.subject,
            displayName: readString(profileClaims.name) ?? identity.name,
            email: readString(profileClaims.email) ?? identity.email,
            message: resolved.message,
            revoke: false,
          });
          return { status: "denied" as const, roleCount: 0, message: resolved.message };
        }
        tenantId = resolved.tenantId;
      }
      if (!isOrganizationTenantId(tenantId)) {
        await ctx.runMutation(internal.authz.recordDirectoryFailure, {
          betterAuthUserId: identity.subject,
          displayName: identity.name,
          email: identity.email,
          message: NO_TENANT_MESSAGE,
          revoke: false,
        });
        return { status: "error" as const, roleCount: 0, message: NO_TENANT_MESSAGE };
      }

      const rejection = rejectToken(accessClaims, tenantId);
      if (rejection) {
        await ctx.runMutation(internal.authz.recordDirectoryFailure, {
          betterAuthUserId: identity.subject,
          displayName: readString(profileClaims.name) ?? identity.name,
          email: readString(profileClaims.email) ?? identity.email,
          message: rejection,
          revoke: true,
        });
        return { status: "denied" as const, roleCount: 0, message: rejection };
      }

      const tokenGroups = readGroups(accessClaims);
      const overage = tokenIndicatesGroupOverage(accessClaims) || !tokenGroups;
      let groupIds = tokenGroups ?? [];
      let source: "graph" | "token" = "token";
      let graphProfile: GraphProfile | null = null;

      if (overage) {
        groupIds = await fetchMemberObjectIds(accessToken);
        source = "graph";
      }

      let entraObjectId = readString(profileClaims.oid) ?? readString(accessClaims.oid);
      if (!entraObjectId || !isEntraGuid(entraObjectId)) {
        graphProfile = await fetchMe(accessToken);
        entraObjectId = graphProfile.id;
      }
      if (!isEntraGuid(entraObjectId)) {
        throw new Error("Microsoft did not return an Entra object ID.");
      }

      const displayName =
        graphProfile?.displayName ??
        readString(profileClaims.name) ??
        identity.name ??
        "Entra user";
      const email =
        graphProfile?.mail ??
        readString(profileClaims.email) ??
        identity.email ??
        undefined;
      const userPrincipalName =
        graphProfile?.userPrincipalName ??
        readString(profileClaims.preferred_username) ??
        undefined;

      const synced = await ctx.runMutation(internal.authz.applyDirectorySync, {
        betterAuthUserId: identity.subject,
        entraObjectId,
        entraTenantId: tenantId,
        displayName,
        email,
        userPrincipalName,
        groupIds,
        source,
      });
      const message =
        synced.roleCount > 0
          ? "Entra group membership was refreshed."
          : `Signed in, but no mapped Entra group grants a ${PRODUCT_NAME} role.`;
      return {
        status: synced.roleCount > 0 ? ("synced" as const) : ("denied" as const),
        roleCount: synced.roleCount,
        message,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Directory sync failed.";
      await ctx.runMutation(internal.authz.recordDirectoryFailure, {
        betterAuthUserId: identity.subject,
        displayName: identity.name,
        email: identity.email,
        message: message.slice(0, 300),
        revoke: false,
      });
      return { status: "error" as const, roleCount: 0, message: message.slice(0, 300) };
    }
  },
});

type GraphProfile = {
  id: string;
  displayName?: string;
  userPrincipalName?: string;
  mail?: string;
};

function readToken(result: unknown) {
  if (!result || typeof result !== "object") {
    return null;
  }
  if ("accessToken" in result && typeof result.accessToken === "string") {
    return result.accessToken;
  }
  return null;
}

function readIdToken(result: unknown) {
  if (!result || typeof result !== "object" || !("idToken" in result)) {
    return null;
  }
  return typeof result.idToken === "string" ? result.idToken : null;
}

function decodeJwtPayload(token: string) {
  const segment = token.split(".")[1];
  if (!segment) {
    throw new Error("Microsoft token is missing a payload.");
  }
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  let parsed: unknown;
  try {
    parsed = JSON.parse(atob(padded));
  } catch {
    throw new Error("Microsoft token payload could not be parsed.");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Microsoft token payload is not an object.");
  }
  return parsed as Record<string, unknown>;
}

function readString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function rejectToken(payload: Record<string, unknown>, tenantId: string) {
  const tid = readString(payload.tid);
  if (!tid || tid.toLowerCase() !== tenantId.toLowerCase()) {
    return "The Microsoft account is outside this organization tenant.";
  }
  const issuer = readString(payload.iss)?.toLowerCase() ?? "";
  const tenant = tenantId.toLowerCase();
  const allowed = new Set([
    `https://login.microsoftonline.com/${tenant}/v2.0`,
    `https://login.microsoftonline.com/${tenant}`,
    `https://sts.windows.net/${tenant}/`,
  ]);
  if (!allowed.has(issuer)) {
    return "The Microsoft token issuer does not match this organization tenant.";
  }
  return null;
}

function tokenIndicatesGroupOverage(payload: Record<string, unknown>) {
  const claimNames = payload._claim_names;
  if (claimNames && typeof claimNames === "object" && "groups" in claimNames) {
    return true;
  }
  return payload.hasgroups === true;
}

function readGroups(payload: Record<string, unknown>) {
  if (!Array.isArray(payload.groups)) {
    return null;
  }
  return payload.groups.filter((group): group is string => typeof group === "string" && isEntraGuid(group));
}

async function fetchMemberObjectIds(accessToken: string) {
  const response = await outboundFetch(GRAPH_MEMBER_OBJECTS, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ securityEnabledOnly: true }),
  });
  if (!response.ok) {
    throw new Error(`Microsoft Graph group lookup failed (${response.status}).`);
  }
  const body: unknown = await response.json();
  const values =
    body && typeof body === "object" && "value" in body && Array.isArray(body.value)
      ? body.value
      : [];
  const groupIds = values.filter((value): value is string => typeof value === "string" && isEntraGuid(value));
  if (groupIds.length > 500) {
    throw new Error("Entra returned more than 500 groups, so access was left unchanged.");
  }
  return groupIds;
}

async function fetchMe(accessToken: string): Promise<GraphProfile> {
  const response = await outboundFetch(GRAPH_ME, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    throw new Error(`Microsoft Graph profile lookup failed (${response.status}).`);
  }
  const body: unknown = await response.json();
  if (!body || typeof body !== "object" || !("id" in body) || typeof body.id !== "string") {
    throw new Error("Microsoft Graph profile did not include an object ID.");
  }
  return {
    id: body.id,
    displayName: "displayName" in body && typeof body.displayName === "string" ? body.displayName : undefined,
    userPrincipalName:
      "userPrincipalName" in body && typeof body.userPrincipalName === "string"
        ? body.userPrincipalName
        : undefined,
    mail: "mail" in body && typeof body.mail === "string" ? body.mail : undefined,
  };
}
