import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  acknowledgmentStatus,
  assetCondition,
  assetStatus,
  attachmentKind,
  categoryKind,
  custodyStatus,
  customFieldValue,
  discoveryDecision,
  discoveryStatus,
  externalSource,
  fieldType,
  integrationProvider,
  locationKind,
  locationScope,
  membershipSource,
  notificationChannel,
  notificationSeverity,
  permission,
  personLifecycle,
  reliabilityStatus,
  roleKey,
  serialSource,
  stockMovementType,
  syncStatus,
  ticketLinkSource,
  ticketOrigin,
} from "./validators";

/**
 * Logical model inferred from spec §§1–2 and §10. Section 11 was not in the
 * source PDF. Serial numbers live only on assetSerials. External payloads
 * live only on assetSourceRecords and discoveryCandidates.payloadJson.
 *
 * Custody, stock, and discovery approval mutations are not implemented in
 * this milestone. When they are, each change must update the durable event
 * row, the current balance or assignment, and an auditEvents row in one
 * Convex mutation. Nothing in this schema is written from Intune, Datto, or
 * Freshdesk without an explicit IT decision.
 */
export default defineSchema({
  users: defineTable({
    betterAuthUserId: v.string(),
    entraObjectId: v.optional(v.string()),
    entraTenantId: v.optional(v.string()),
    email: v.optional(v.string()),
    displayName: v.string(),
    userPrincipalName: v.optional(v.string()),
    department: v.optional(v.string()),
    jobTitle: v.optional(v.string()),
    lifecycle: personLifecycle,
    accountEnabled: v.boolean(),
    isArchived: v.boolean(),
    archivedAt: v.optional(v.number()),
    lastMembershipSyncAt: v.optional(v.number()),
    membershipSyncError: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_better_auth_user_id", ["betterAuthUserId"])
    .index("by_entra_object_id", ["entraObjectId"])
    .index("by_lifecycle", ["lifecycle"])
    .index("by_is_archived", ["isArchived"]),

  roles: defineTable({
    key: roleKey,
    name: v.string(),
    description: v.string(),
    isSystem: v.boolean(),
    isArchived: v.boolean(),
    archivedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_key", ["key"]),

  rolePermissions: defineTable({
    roleId: v.id("roles"),
    permission,
  })
    .index("by_role", ["roleId"])
    .index("by_role_and_permission", ["roleId", "permission"]),

  entraGroupRoleMappings: defineTable({
    entraTenantId: v.string(),
    entraGroupObjectId: v.string(),
    roleId: v.id("roles"),
    displayLabel: v.optional(v.string()),
    createdByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_group", ["entraGroupObjectId"])
    .index("by_tenant_and_group", ["entraTenantId", "entraGroupObjectId"])
    .index("by_role", ["roleId"]),

  userGroupMemberships: defineTable({
    userId: v.id("users"),
    entraTenantId: v.string(),
    entraGroupObjectId: v.string(),
    source: membershipSource,
    observedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_group", ["entraGroupObjectId"])
    .index("by_user_and_group", ["userId", "entraGroupObjectId"]),

  userRoleGrants: defineTable({
    userId: v.id("users"),
    roleId: v.id("roles"),
    source: v.union(v.literal("entra_group"), v.literal("local_dev")),
    entraGroupObjectId: v.optional(v.string()),
    locationScope,
    grantedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_role", ["userId", "roleId"])
    .index("by_role", ["roleId"]),

  categories: defineTable({
    name: v.string(),
    slug: v.string(),
    description: v.optional(v.string()),
    kind: categoryKind,
    isArchived: v.boolean(),
    archivedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_is_archived", ["isArchived"]),

  categoryFields: defineTable({
    categoryId: v.id("categories"),
    key: v.string(),
    label: v.string(),
    fieldType,
    required: v.boolean(),
    allowedValues: v.optional(v.array(v.string())),
    defaultJson: v.optional(v.string()),
    validationJson: v.optional(v.string()),
    sortOrder: v.number(),
    isArchived: v.boolean(),
    archivedAt: v.optional(v.number()),
  })
    .index("by_category", ["categoryId"])
    .index("by_category_and_key", ["categoryId", "key"]),

  locations: defineTable({
    name: v.string(),
    code: v.optional(v.string()),
    kind: locationKind,
    parentId: v.optional(v.id("locations")),
    path: v.string(),
    isArchived: v.boolean(),
    archivedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_parent", ["parentId"])
    .index("by_path", ["path"])
    .index("by_code", ["code"]),

  assets: defineTable({
    assetTag: v.string(),
    categoryId: v.id("categories"),
    name: v.string(),
    make: v.optional(v.string()),
    model: v.optional(v.string()),
    condition: assetCondition,
    status: assetStatus,
    locationId: v.optional(v.id("locations")),
    assigneeId: v.optional(v.id("users")),
    purchaseDate: v.optional(v.number()),
    purchaseCostMinor: v.optional(v.number()),
    purchaseCurrency: v.optional(v.string()),
    vendor: v.optional(v.string()),
    warrantyExpiresAt: v.optional(v.number()),
    customFields: v.array(customFieldValue),
    notes: v.optional(v.string()),
    isArchived: v.boolean(),
    archivedAt: v.optional(v.number()),
    createdByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_asset_tag", ["assetTag"])
    .index("by_category", ["categoryId"])
    .index("by_status", ["status"])
    .index("by_location", ["locationId"])
    .index("by_assignee", ["assigneeId"])
    .index("by_is_archived", ["isArchived"]),

  assetSerials: defineTable({
    assetId: v.id("assets"),
    serialRaw: v.string(),
    serialNormalized: v.string(),
    isPrimary: v.boolean(),
    source: serialSource,
    createdAt: v.number(),
  })
    .index("by_serial_normalized", ["serialNormalized"])
    .index("by_asset", ["assetId"]),

  assetSourceRecords: defineTable({
    assetId: v.optional(v.id("assets")),
    source: externalSource,
    externalId: v.string(),
    payloadJson: v.string(),
    lastSeenAt: v.number(),
    absentSince: v.optional(v.number()),
  })
    .index("by_source_and_external_id", ["source", "externalId"])
    .index("by_asset", ["assetId"]),

  stockItems: defineTable({
    sku: v.string(),
    name: v.string(),
    categoryId: v.optional(v.id("categories")),
    unit: v.string(),
    description: v.optional(v.string()),
    isArchived: v.boolean(),
    archivedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_sku", ["sku"])
    .index("by_category", ["categoryId"])
    .index("by_is_archived", ["isArchived"]),

  stockBalances: defineTable({
    stockItemId: v.id("stockItems"),
    locationId: v.id("locations"),
    quantity: v.number(),
    updatedAt: v.number(),
  })
    .index("by_item_and_location", ["stockItemId", "locationId"])
    .index("by_item", ["stockItemId"])
    .index("by_location", ["locationId"]),

  stockMovements: defineTable({
    stockItemId: v.id("stockItems"),
    movementType: stockMovementType,
    quantity: v.number(),
    fromLocationId: v.optional(v.id("locations")),
    toLocationId: v.optional(v.id("locations")),
    actorUserId: v.id("users"),
    reason: v.optional(v.string()),
    idempotencyKey: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_item", ["stockItemId"])
    .index("by_actor", ["actorUserId"])
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_created", ["createdAt"]),

  custodyAssignments: defineTable({
    assetId: v.id("assets"),
    assigneeId: v.id("users"),
    assignedByUserId: v.id("users"),
    status: custodyStatus,
    assignedAt: v.number(),
    returnedAt: v.optional(v.number()),
    returnCondition: v.optional(assetCondition),
    locationId: v.optional(v.id("locations")),
    suggestedFromIntune: v.boolean(),
    notes: v.optional(v.string()),
  })
    .index("by_asset", ["assetId"])
    .index("by_assignee", ["assigneeId"])
    .index("by_asset_and_status", ["assetId", "status"])
    .index("by_status", ["status"]),

  acknowledgments: defineTable({
    custodyAssignmentId: v.id("custodyAssignments"),
    userId: v.id("users"),
    status: acknowledgmentStatus,
    requestedAt: v.number(),
    signedAt: v.optional(v.number()),
    signatureFormat: v.optional(v.string()),
    signaturePayload: v.optional(v.string()),
    acknowledgmentTextVersion: v.optional(v.string()),
    emailMessageId: v.optional(v.string()),
  })
    .index("by_assignment", ["custodyAssignmentId"])
    .index("by_user", ["userId"])
    .index("by_status", ["status"]),

  discoveryCandidates: defineTable({
    source: externalSource,
    externalId: v.string(),
    serialNormalized: v.optional(v.string()),
    proposedAssetId: v.optional(v.id("assets")),
    status: discoveryStatus,
    conflictFlags: v.array(v.string()),
    payloadJson: v.string(),
    firstSeenAt: v.number(),
    lastSeenAt: v.number(),
    absentSince: v.optional(v.number()),
  })
    .index("by_source_and_external_id", ["source", "externalId"])
    .index("by_status", ["status"])
    .index("by_serial", ["serialNormalized"])
    .index("by_proposed_asset", ["proposedAssetId"]),

  discoveryApprovals: defineTable({
    candidateId: v.id("discoveryCandidates"),
    decision: discoveryDecision,
    decidedByUserId: v.id("users"),
    decidedAt: v.number(),
    notes: v.optional(v.string()),
    resultingAssetId: v.optional(v.id("assets")),
  })
    .index("by_candidate", ["candidateId"])
    .index("by_decided_by", ["decidedByUserId"]),

  tickets: defineTable({
    freshdeskTicketId: v.string(),
    subject: v.string(),
    status: v.string(),
    openedAt: v.number(),
    url: v.optional(v.string()),
    requesterEmail: v.optional(v.string()),
    origin: ticketOrigin,
    rawJson: v.optional(v.string()),
  })
    .index("by_freshdesk_id", ["freshdeskTicketId"])
    .index("by_opened_at", ["openedAt"]),

  ticketAssetLinks: defineTable({
    ticketId: v.id("tickets"),
    assetId: v.id("assets"),
    linkSource: ticketLinkSource,
    linkedAt: v.number(),
    linkedByUserId: v.optional(v.id("users")),
  })
    .index("by_ticket", ["ticketId"])
    .index("by_asset", ["assetId"])
    .index("by_ticket_and_asset", ["ticketId", "assetId"]),

  reliabilityReviews: defineTable({
    assetId: v.id("assets"),
    windowStart: v.number(),
    windowEnd: v.number(),
    qualifyingTicketCount: v.number(),
    recurringIncidentCount: v.optional(v.number()),
    status: reliabilityStatus,
    openedAt: v.number(),
    resolvedAt: v.optional(v.number()),
  })
    .index("by_asset", ["assetId"])
    .index("by_status", ["status"]),

  notifications: defineTable({
    userId: v.id("users"),
    channel: notificationChannel,
    severity: notificationSeverity,
    title: v.string(),
    body: v.string(),
    href: v.optional(v.string()),
    isRead: v.boolean(),
    readAt: v.optional(v.number()),
    digestKey: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_is_read", ["userId", "isRead"])
    .index("by_created", ["createdAt"]),

  auditEvents: defineTable({
    actorUserId: v.optional(v.id("users")),
    action: v.string(),
    entityTable: v.string(),
    entityId: v.string(),
    beforeJson: v.optional(v.string()),
    afterJson: v.optional(v.string()),
    metadataJson: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_entity", ["entityTable", "entityId"])
    .index("by_actor", ["actorUserId"])
    .index("by_action", ["action"])
    .index("by_created", ["createdAt"]),

  /**
   * Non-secret integration settings live in `settingsJson`. `secretEnvName`
   * is the bootstrap env var name for providers that still keep a secret
   * outside the database. Entra OIDC is the exception: `secretValue` holds
   * the client secret so an admin can rotate it without a redeploy. Queries
   * that serve the admin UI must not return `secretValue`.
   */
  integrationConfigs: defineTable({
    provider: integrationProvider,
    enabled: v.boolean(),
    settingsJson: v.string(),
    secretEnvName: v.optional(v.string()),
    secretValue: v.optional(v.string()),
    updatedByUserId: v.optional(v.id("users")),
    updatedAt: v.number(),
  }).index("by_provider", ["provider"]),

  integrationSyncRuns: defineTable({
    provider: integrationProvider,
    startedAt: v.number(),
    finishedAt: v.optional(v.number()),
    status: syncStatus,
    error: v.optional(v.string()),
    statsJson: v.optional(v.string()),
  })
    .index("by_provider_and_started", ["provider", "startedAt"])
    .index("by_status", ["status"]),

  attachments: defineTable({
    ownerTable: v.string(),
    ownerId: v.string(),
    storageId: v.optional(v.id("_storage")),
    kind: attachmentKind,
    fileName: v.string(),
    contentType: v.string(),
    createdByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
  }).index("by_owner", ["ownerTable", "ownerId"]),
});
