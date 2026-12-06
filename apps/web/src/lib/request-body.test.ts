import assert from "node:assert/strict";
import test from "node:test";
import { readLimitedText } from "./request-body.ts";

const post = (body: string, headers: Record<string, string> = {}) =>
  new Request("https://nidus.sh/api/v1/assets", { method: "POST", body, headers });

test("a body within the limit is read whole", async () => {
  assert.equal(await readLimitedText(post('{"a":1}'), 100), '{"a":1}');
});

test("the limit counts UTF-8 bytes, not characters", async () => {
  // Four characters, twelve bytes.
  assert.equal(await readLimitedText(post("€€€€"), 11), null);
  assert.equal(await readLimitedText(post("€€€€"), 12), "€€€€");
});

test("a declared length over the limit is refused before reading", async () => {
  assert.equal(await readLimitedText(post("tiny", { "content-length": "999999" }), 100), null);
});

test("an empty body reads as empty text", async () => {
  assert.equal(await readLimitedText(new Request("https://nidus.sh/x", { method: "POST" }), 10), "");
});
