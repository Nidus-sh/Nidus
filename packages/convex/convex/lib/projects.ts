import { buildSearchText } from "@itam/shared";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { holderLabel } from "./assignees";
import { itamError } from "./errors";
import type { LocationScope } from "./locationScope";

type Reader = QueryCtx | MutationCtx;

/**
 * Location scope for projects (#87): a person limited to some locations sees
 * a project when any of its locations is in their scope. A project with no
 * locations is outside every scope, as an unlocated asset is.
 */
export function projectInScope(scope: LocationScope, project: Pick<Doc<"projects">, "locationIds">) {
  if (scope.all) return true;
  return project.locationIds.some((id) => scope.ids.has(id));
}

/** The project, in the caller's company and scope, or NOT_FOUND. */
export async function requireProject(
  ctx: Reader,
  access: { company: { _id: Id<"tenants"> }; scope: LocationScope },
  projectId: Id<"projects">,
) {
  const project = await ctx.db.get(projectId);
  if (!project || project.tenantId !== access.company._id || !projectInScope(access.scope, project)) {
    throw itamError("NOT_FOUND", "Project was not found.");
  }
  return project;
}

/** An optional project for a trip, time entry, or stock issue: same company, not archived. */
export async function optionalProject(
  ctx: Reader,
  tenantId: Id<"tenants">,
  projectId: Id<"projects"> | undefined | null,
) {
  if (!projectId) return null;
  const project = await ctx.db.get(projectId);
  if (!project || project.tenantId !== tenantId) {
    throw itamError("NOT_FOUND", "Project was not found.");
  }
  if (project.isArchived) {
    throw itamError("BAD_REQUEST", "That project is archived.");
  }
  return project;
}

export function projectSearchText(project: {
  name: string;
  code?: string | null;
  description?: string | null;
  costCenter?: string | null;
}) {
  return buildSearchText([project.name, project.code, project.description, project.costCenter]);
}

/** Name for a stored user or directory person, or null when neither resolves. */
export async function personName(
  ctx: Reader,
  tenantId: Id<"tenants">,
  userId: Id<"users"> | undefined,
  personId: Id<"directoryPeople"> | undefined,
) {
  return (await holderLabel(ctx, tenantId, userId, personId))?.name ?? null;
}
