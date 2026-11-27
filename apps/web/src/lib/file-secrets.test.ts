import assert from "node:assert/strict";
import test from "node:test";
import { directUploadCredentials, fileSecrets } from "./file-secrets.ts";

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

const r2 = { R2_ACCOUNT_ID: "acct", R2_ACCESS_KEY_ID: "prod-id", R2_SECRET_ACCESS_KEY: "prod-r2", DEV_R2_ACCOUNT_ID: "acct", DEV_R2_ACCESS_KEY_ID: "dev-id", DEV_R2_SECRET_ACCESS_KEY: "dev-r2" };

test("direct uploads use the prod R2 token and bucket by default", () => {
  assert.deepEqual(directUploadCredentials(r2), { accountId: "acct", bucket: "nidus-files", accessKeyId: "prod-id", secretAccessKey: "prod-r2" });
});

test("a preview version uses the DEV_ R2 token and the dev bucket", () => {
  assert.deepEqual(directUploadCredentials({ ...r2, ITAM_FILES_SET: "dev" }), { accountId: "acct", bucket: "nidus-files-dev", accessKeyId: "dev-id", secretAccessKey: "dev-r2" });
  assert.equal(directUploadCredentials({ R2_ACCOUNT_ID: "acct", R2_ACCESS_KEY_ID: "prod-id", R2_SECRET_ACCESS_KEY: "prod-r2", ITAM_FILES_SET: "dev" }), null);
});

test("direct uploads stay off until the whole token is set", () => {
  assert.equal(directUploadCredentials({ R2_ACCOUNT_ID: "acct", R2_ACCESS_KEY_ID: "prod-id" }), null);
  assert.equal(directUploadCredentials(undefined), null);
});
