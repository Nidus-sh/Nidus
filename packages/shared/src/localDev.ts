/**
 * Fixed account for the localhost preview bypass. The password is not a
 * secret: the Convex deployment only accepts it when ITAM_LOCAL_DEV_BYPASS
 * is true and SITE_URL is localhost or 127.0.0.1.
 */
export const LOCAL_DEV_ADMIN_EMAIL = "local-admin@nidus.localhost";
export const LOCAL_DEV_ADMIN_PASSWORD = "local-admin-dev-only";
export const LOCAL_DEV_ADMIN_NAME = "Local admin";
