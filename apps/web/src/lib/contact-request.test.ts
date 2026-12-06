import assert from "node:assert/strict";
import test from "node:test";
import { validateContact } from "../../../../packages/shared/src/contact.ts";
import { buildContactMail, handleContact, type ContactDeps, type ContactMail } from "./contact-request.ts";

const form = { name: "Ada Lovelace", email: "ada@contoso.example", company: "Contoso <Ltd>", teamSize: "6", message: "Hi <b>there</b>" };

function deps(overrides: Partial<ContactDeps> = {}) {
  const calls = { stored: 0, sent: [] as ContactMail[], delivery: [] as Array<{ sent: boolean; error?: string }>, logs: [] as string[] };
  const value: ContactDeps = {
    validate: validateContact,
    allow: async () => true,
    store: async () => {
      calls.stored += 1;
      return { id: "row1", deliveryToken: "tok" };
    },
    recordDelivery: async (_id, _token, sent, error) => {
      calls.delivery.push({ sent, ...(error ? { error } : {}) });
    },
    send: async (mail) => {
      calls.sent.push(mail);
    },
    to: "ops@nidus.example",
    from: "hello@nidus.sh",
    log: (message) => calls.logs.push(message),
    ...overrides,
  };
  return { value, calls };
}

test("stores then emails the fixed recipient with the visitor as reply-to", async () => {
  const { value, calls } = deps();
  const out = await handleContact(form, "contact:1.2.3.4", value);
  assert.equal(out.status, 200);
  assert.deepEqual(out.result, { ok: true, stored: true, emailed: true });
  assert.equal(calls.stored, 1);
  assert.equal(calls.sent[0]?.to, "ops@nidus.example");
  assert.deepEqual(calls.sent[0]?.replyTo, { email: "ada@contoso.example", name: "Ada Lovelace" });
  assert.deepEqual(calls.delivery, [{ sent: true }]);
});

test("honeypot submissions are dropped silently", async () => {
  const { value, calls } = deps();
  const out = await handleContact({ ...form, website: "http://spam" }, "k", value);
  assert.equal(out.status, 200);
  assert.equal(calls.stored, 0);
  assert.equal(calls.sent.length, 0);
});

test("per-IP limit returns 429 before storing", async () => {
  const { value, calls } = deps({ allow: async () => false });
  const out = await handleContact(form, "k", value);
  assert.equal(out.status, 429);
  assert.equal(calls.stored, 0);
});

test("invalid input names the field", async () => {
  const { value } = deps();
  const out = await handleContact({ ...form, email: "bad" }, "k", value);
  assert.equal(out.status, 400);
  assert.deepEqual(out.result, { ok: false, field: "email", message: "Enter a valid email address." });
  assert.equal((await handleContact("nope", "k", value)).status, 400);
});

test("a failed email still succeeds because the message is stored", async () => {
  const failure = Object.assign(new Error("destination address not verified"), { code: "E_RECIPIENT_NOT_ALLOWED" });
  const { value, calls } = deps({
    send: async () => {
      throw failure;
    },
  });
  const out = await handleContact(form, "k", value);
  assert.deepEqual(out.result, { ok: true, stored: true, emailed: false });
  assert.equal(calls.delivery[0]?.sent, false);
  assert.match(calls.delivery[0]?.error ?? "", /E_RECIPIENT_NOT_ALLOWED/);
});

test("no mail binding still stores", async () => {
  const { value, calls } = deps({ send: null });
  const out = await handleContact(form, "k", value);
  assert.deepEqual(out.result, { ok: true, stored: true, emailed: false });
  assert.equal(calls.delivery[0]?.sent, false);
});

test("missing recipient still succeeds when stored", async () => {
  const { value, calls } = deps({ to: "" });
  const out = await handleContact(form, "k", value);
  assert.equal(out.status, 200);
  assert.deepEqual(out.result, { ok: true, stored: true, emailed: false });
  assert.equal(calls.sent.length, 0);
  assert.deepEqual(calls.delivery, [{ sent: false, error: "CONTACT_TO_EMAIL not configured" }]);
});

test("Convex rate limit text reaches the visitor; other store errors do not leak", async () => {
  const limited = deps({
    store: async () => {
      throw Object.assign(new Error("x"), { data: { code: "BAD_REQUEST", message: "Please try again in an hour." } });
    },
  });
  const out = await handleContact(form, "k", limited.value);
  assert.equal(out.status, 429);
  assert.deepEqual(out.result, { ok: false, message: "Please try again in an hour." });
  const down = deps({
    store: async () => {
      throw new Error("internal stack details");
    },
  });
  const failed = await handleContact(form, "k", down.value);
  assert.equal(failed.status, 502);
  assert.equal(down.calls.sent.length, 0);
  assert.doesNotMatch(JSON.stringify(failed.result), /stack/);
});

test("mail body escapes HTML", () => {
  const checked = validateContact(form);
  assert.ok(checked.ok);
  const mail = buildContactMail(checked.value, "to@x.example", "hello@nidus.sh", new Date(0));
  assert.match(mail.html, /Contoso &lt;Ltd&gt;/);
  assert.match(mail.html, /Hi &lt;b&gt;there&lt;\/b&gt;/);
  assert.doesNotMatch(mail.html, /<b>there/);
  assert.equal(mail.subject, "Nidus access request: Contoso <Ltd>");
  assert.match(mail.text, /IT team size: 6/);
});
