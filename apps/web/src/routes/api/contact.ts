import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { validateContact } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { ConvexHttpClient } from "convex/browser";
import {
  CONTACT_BODY_MAX_BYTES,
  DEFAULT_CONTACT_FROM,
  DEFAULT_CONTACT_TO,
  handleContact,
  type ContactMail,
} from "~/lib/contact-request";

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
  const convex = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL);
  const ip = request.headers.get("cf-connecting-ip")?.trim() || "unknown";

  const { status, result } = await handleContact(body, `contact:${ip}`, {
    validate: validateContact,
    allow: async (key) => (limiter ? (await limiter.limit({ key })).success : true),
    store: async (value) => {
      const stored = await convex.mutation(api.contact.submit, value);
      return { id: stored.id, deliveryToken: stored.deliveryToken };
    },
    recordDelivery: async (id, deliveryToken, sent, error) => {
      await convex.mutation(api.contact.recordDelivery, {
        id: id as Id<"contactSubmissions">,
        deliveryToken,
        sent,
        ...(error ? { error } : {}),
      });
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
