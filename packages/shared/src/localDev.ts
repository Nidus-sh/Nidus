/**
 * Fixed account for the localhost preview bypass. The password is not a
 * secret: the Convex deployment only accepts it when ITAM_LOCAL_DEV_BYPASS
 * is true and SITE_URL is localhost or 127.0.0.1.
 */
export const LOCAL_DEV_ADMIN_EMAIL = "local-admin@nidus.localhost";
export const LOCAL_DEV_ADMIN_PASSWORD = "local-admin-dev-only";
export const LOCAL_DEV_ADMIN_NAME = "Local admin";

/**
 * Fixed platform operator for the same localhost bypass. It is a separate
 * account because operators cannot also be company users. The server skips
 * the password-route block and the two-factor gate for this email only when
 * the bypass is on.
 */
export const LOCAL_DEV_OPERATOR_EMAIL = "local-operator@nidus.localhost";
export const LOCAL_DEV_OPERATOR_PASSWORD = "local-operator-dev-only";
export const LOCAL_DEV_OPERATOR_NAME = "Local operator";
