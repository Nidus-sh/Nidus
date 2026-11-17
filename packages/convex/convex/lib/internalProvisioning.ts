/**
 * Provisioning source for Better Auth users that Nidus creates itself (company,
 * demo, operator and signup accounts keyed by a synthetic address). Better Auth
 * 1.7 requires a source on `internalAdapter.createUser`; it is not an OAuth or
 * SSO provider, so no `validateUserInfo` hook reads it.
 */
export const INTERNAL_PROVISIONING_SOURCE = { method: "nidus-internal" } as const;
