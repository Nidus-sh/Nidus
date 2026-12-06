/** Pure helpers for the operator tenant lifecycle and people screens. */

export type LifecycleAction = "archive" | "archiveRelease" | "release" | "restore" | "delete" | "resume";

export type LifecycleState = {
  status: string;
  slugReleasedAt: number | null;
  deletionStartedAt: number | null;
};

/** Which lifecycle actions an operator may take right now. Delete is only offered once archived. */
export function lifecycleActions(state: LifecycleState): LifecycleAction[] {
  if (state.deletionStartedAt !== null) {
    return ["resume"];
  }
  if (state.status !== "archived") {
    return ["archive", "archiveRelease"];
  }
  return state.slugReleasedAt === null ? ["restore", "release", "delete"] : ["restore", "delete"];
}

/** True when the typed confirmation matches the subdomain (surrounding spaces and case ignored). */
export function deleteConfirmed(typed: string, slug: string) {
  const value = typed.trim().toLowerCase();
  return value.length > 0 && value === slug.trim().toLowerCase();
}

const AUDIT_LABELS: Record<string, string> = {
  "platform.user_role_changed": "Role changed",
  "platform.user_deactivated": "Person deactivated",
  "platform.user_reactivated": "Person reactivated",
  "platform.owner_transferred": "Owner transferred",
  "platform.owner_temp_password_issued": "Owner temp password issued",
  "platform.company_archived": "Company archived",
  "platform.company_restored": "Company restored",
  "platform.company_slug_released": "Subdomain released",
  "platform.company_deletion_started": "Deletion started",
  "platform.company_deleted": "Company deleted",
  "platform.billing_started": "Moved onto a plan",
  "platform.billing_updated": "Plan changed",
  "platform.billing_grant_added": "Grant added",
  "platform.billing_grant_removed": "Grant removed",
  "platform.billing_grant_expired": "Grant ended",
  "platform.nonprofit_enabled": "Nonprofit pricing on",
  "platform.nonprofit_updated": "Nonprofit pricing changed",
  "platform.nonprofit_removed": "Nonprofit pricing removed",
  "platform.tax_exempt_set": "Marked tax exempt",
  "platform.tax_exempt_updated": "Tax exemption changed",
  "platform.tax_exempt_removed": "Tax exemption removed",
  "platform.tax_exempt_expired": "Tax exemption expired",
  "billing.subscription_synced": "Subscription updated by Stripe",
  "billing.payment_failed": "Payment failed",
  "billing.trial_ended": "Trial ended",
  "billing.refunded": "Refund issued",
  "billing.dispute_opened": "Payment disputed",
  "billing.fraud_warning": "Fraud warning",
};

export function auditLabel(action: string) {
  const known = AUDIT_LABELS[action];
  if (known) {
    return known;
  }
  const rest = action.replace(/^platform\./, "").replaceAll("_", " ");
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}
