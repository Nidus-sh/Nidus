/**
 * The file-signing secret and encryption key this Worker version uses.
 *
 * PR previews are preview-only versions of the prod Worker (see
 * .github/workflows/preview.yml). Worker secrets are shared by every version,
 * so the preview version sets the plain var `ITAM_FILES_SET=dev` and reads the
 * dev values from the `DEV_`-prefixed secrets instead. It never falls back to
 * the prod values, so a preview cannot sign or encrypt with prod keys.
 */
export function fileSecrets(env: unknown): { secret: string | null; encryptionKey: string | null } {
  const vars = (env ?? {}) as Record<string, unknown>;
  const prefix = vars.ITAM_FILES_SET === "dev" ? "DEV_" : "";
  const read = (name: string) => {
    const value = vars[`${prefix}${name}`];
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };
  return { secret: read("ITAM_FILES_SECRET"), encryptionKey: read("ITAM_FILES_ENCRYPTION_KEY") };
}

/**
 * The R2 API token for presigned installer uploads (`/files/direct`), from the
 * Worker secrets `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`
 * (`DEV_`-prefixed on a preview version, like the file secrets). The bucket
 * matches the `FILES` binding: nidus-files, or nidus-files-dev on a preview.
 * Null until all three are set, and then only small installers can upload.
 */
export function directUploadCredentials(
  env: unknown,
): { accountId: string; bucket: string; accessKeyId: string; secretAccessKey: string } | null {
  const vars = (env ?? {}) as Record<string, unknown>;
  const dev = vars.ITAM_FILES_SET === "dev";
  const read = (name: string) => {
    const value = vars[`${dev ? "DEV_" : ""}${name}`];
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };
  const accountId = read("R2_ACCOUNT_ID");
  const accessKeyId = read("R2_ACCESS_KEY_ID");
  const secretAccessKey = read("R2_SECRET_ACCESS_KEY");
  if (!accountId || !accessKeyId || !secretAccessKey) {
    return null;
  }
  return { accountId, bucket: dev ? "nidus-files-dev" : "nidus-files", accessKeyId, secretAccessKey };
}
