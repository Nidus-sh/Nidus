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
