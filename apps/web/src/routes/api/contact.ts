import { validateContact } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import {
  CONTACT_BODY_MAX_BYTES,
  DEFAULT_CONTACT_FROM,
  DEFAULT_CONTACT_TO,
  handleContact,
  type ContactMail,
} from "~/lib/contact-request";
import { WORKER_PROOF_HEADER, workerProof } from "~/lib/worker-proxy";

type MailBinding = { send: (message: ContactMail) => Promise<unknown> };
type RateLimitBinding = { limit: (options: { key: string }) => Promise<{ success: boolean }> };

function stringVar(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

async function workerEnv(): Promise<Record<string, unknown>> {
  try {
    const mod = await import("cloudflare:workers");
    return mod.env ?? {};
  } catch {
    return {};
  }
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function sameHost(origin: string, url: string) {
  try {
    return new URL(origin).host === new URL(url).host;
  } catch {
    return false;
  }
}

/**
 * Calls the Convex contact route. It accepts only requests with this Worker's
 * proof, so the per-IP limit and honeypot here cannot be skipped by calling
 * Convex directly. A refusal with a message is thrown in the shape
 * `convexBadRequest` reads, so the visitor sees it.
 */
async function callConvexContact(path: string, payload: unknown) {
  const siteUrl = import.meta.env.VITE_CONVEX_SITE_URL;
  const proof = await workerProof();
  if (!siteUrl || !proof) {
    throw new Error("Contact storage is not configured (VITE_CONVEX_SITE_URL or ITAM_FILES_SECRET missing).");
  }
  const response = await fetch(`${siteUrl.replace(/\/+$/, "")}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", [WORKER_PROOF_HEADER]: proof },
    body: JSON.stringify(payload),
  });
  const body = (await response.json().catch(() => null)) as { ok?: boolean; message?: string } & Record<string, unknown> | null;
  if (response.status === 400 && body?.message) {
    throw Object.assign(new Error(body.message), { data: { code: "BAD_REQUEST", message: body.message } });
  }
  if (!response.ok || !body?.ok) {
    throw new Error(`Convex contact route answered ${response.status}`);
  }
  return body;
}

async function post(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && !sameHost(origin, request.url)) {
    return json(403, { ok: false, message: "Cross-site form posts are not allowed." });
  }
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > CONTACT_BODY_MAX_BYTES) {
    return json(413, { ok: false, message: "That message is too long." });
  }
  const raw = await request.text();
  if (raw.length > CONTACT_BODY_MAX_BYTES) {
    return json(413, { ok: false, message: "That message is too long." });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { ok: false, message: "Send the form fields as JSON." });
  }

  const env = await workerEnv();
  const mailer = env.CONTACT_MAILER as MailBinding | undefined;
  const limiter = env.CONTACT_RATE_LIMITER as RateLimitBinding | undefined;
  const ip = request.headers.get("cf-connecting-ip")?.trim() || "unknown";

  const { status, result } = await handleContact(body, `contact:${ip}`, {
    validate: validateContact,
    allow: async (key) => (limiter ? (await limiter.limit({ key })).success : true),
    store: async (value) => {
      const stored = await callConvexContact("/contact/submit", value);
      return { id: String(stored.id), deliveryToken: String(stored.deliveryToken) };
    },
    recordDelivery: async (id, deliveryToken, sent, error) => {
      await callConvexContact("/contact/delivery", { id, deliveryToken, sent, ...(error ? { error } : {}) });
    },
    send: mailer && typeof mailer.send === "function" ? async (mail) => void (await mailer.send(mail)) : null,
    to: stringVar(env.CONTACT_TO_EMAIL, DEFAULT_CONTACT_TO),
    from: stringVar(env.CONTACT_FROM_EMAIL, DEFAULT_CONTACT_FROM),
    // Never log the visitor's details, only what went wrong.
    log: (message, detail) => console.warn(message, detail ?? {}),
  });
  return json(status, result);
}

export const Route = createFileRoute("/api/contact")({
  server: {
    handlers: {
      POST: ({ request }) => post(request),
    },
  },
});
