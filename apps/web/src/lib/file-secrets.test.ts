import assert from "node:assert/strict";
import test from "node:test";
import { fileSecrets } from "./file-secrets.ts";

const env = {
  ITAM_FILES_SECRET: " prod-secret ",
  ITAM_FILES_ENCRYPTION_KEY: "prod-key",
  DEV_ITAM_FILES_SECRET: "dev-secret",
  DEV_ITAM_FILES_ENCRYPTION_KEY: "dev-key",
};

test("uses the prod secrets by default", () => {
  assert.deepEqual(fileSecrets(env), { secret: "prod-secret", encryptionKey: "prod-key" });
});

test("uses the DEV_ secrets on a preview version", () => {
  assert.deepEqual(fileSecrets({ ...env, ITAM_FILES_SET: "dev" }), { secret: "dev-secret", encryptionKey: "dev-key" });
});

test("never falls back to prod secrets on a preview version", () => {
  assert.deepEqual(fileSecrets({ ITAM_FILES_SECRET: "prod-secret", ITAM_FILES_ENCRYPTION_KEY: "prod-key", ITAM_FILES_SET: "dev" }), {
    secret: null,
    encryptionKey: null,
  });
});

test("handles a missing env", () => {
  assert.deepEqual(fileSecrets(undefined), { secret: null, encryptionKey: null });
});
