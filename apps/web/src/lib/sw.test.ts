import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/**
 * Loads public/sw.js in a sandbox (no `caches`, so no listeners are wired)
 * and checks the pure routing and caching rules it exposes.
 */
type Strategy = "network-only" | "navigate" | "asset" | "static" | "font";
type SwApi = {
  VERSION: string;
  SHELL_CACHE: string;
  ASSET_CACHE: string;
  OFFLINE_URL: string;
  PRECACHE: string[];
  strategyFor: (request: { method: string; url: string; mode?: string; headers?: Headers }, origin: string) => Strategy;
  cacheable: (response: Response) => boolean;
  unredirect: (response: Response | undefined) => Promise<Response | undefined>;
  passThrough: (
    event: { request: { mode?: string }; preloadResponse?: Promise<Response | undefined> },
    fetchImpl: (request: unknown) => Promise<Response>,
  ) => Promise<Response>;
  needsPassThrough: (event: { request: { mode?: string }; preloadResponse?: Promise<Response | undefined> }) => boolean;
};

const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const sandbox: { self: Record<string, unknown>; URL: typeof URL; Response: typeof Response } = { self: {}, URL, Response };
vm.runInNewContext(source, sandbox);
const sw = sandbox.self.__nidusSw as SwApi;

const ORIGIN = "https://acme.nidus.example";
const get = (path: string, mode = "cors", headers?: HeadersInit) =>
  sw.strategyFor({ method: "GET", url: new URL(path, ORIGIN).toString(), mode, headers: new Headers(headers) }, ORIGIN);

test("the worker exposes its rules and a build-stamped version", () => {
  assert.ok(sw, "sw.js sets self.__nidusSw");
  assert.equal(sw.VERSION, "__NIDUS_SW_VERSION__", "placeholder is replaced at build time");
  assert.ok(sw.PRECACHE.includes(sw.OFFLINE_URL));
});

test("auth, API, and server function requests are never cached", () => {
  for (const path of [
    "/api/auth/get-session",
    "/api/auth/callback/microsoft?code=x",
    "/api/auth/sign-in/email",
    "/api/contact",
    "/_serverFn/abc123",
    "/_server/whatever",
    "/platform/api/tenants",
    "/company-icon/acme?manifest=any",
    "/__manifest",
  ]) {
    assert.equal(get(path), "network-only", path);
    // Even as a top-level navigation (OAuth callbacks are navigations).
    assert.equal(get(path, "navigate"), "network-only", `${path} (navigate)`);
  }
});

test("Convex, PostHog, and other origins pass straight through", () => {
  for (const url of [
    "https://flippant-puma-801.convex.cloud/api/query",
    "wss://flippant-puma-801.convex.cloud/api/sync",
    "https://us.i.posthog.com/e/",
    "https://evil.example/assets/app.js",
  ]) {
    assert.equal(sw.strategyFor({ method: "GET", url, mode: "cors", headers: new Headers() }, ORIGIN), "network-only", url);
  }
});

test("non-GET and range requests are never handled", () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    assert.equal(sw.strategyFor({ method, url: `${ORIGIN}/assets/app.js`, headers: new Headers() }, ORIGIN), "network-only", method);
  }
  assert.equal(get("/assets/video.mp4", "no-cors", { range: "bytes=0-" }), "network-only");
});

test("page navigations go to the network (offline page only on failure), never a cache", () => {
  assert.equal(get("/dashboard", "navigate"), "navigate");
  assert.equal(get("/assets/abc", "navigate"), "navigate");
  // The same paths fetched as data are not cached either.
  assert.equal(get("/dashboard"), "network-only");
  assert.equal(get("/manifest.webmanifest"), "network-only");
  assert.equal(get("/site.webmanifest"), "network-only");
  assert.equal(get("/robots.txt"), "network-only");
});

test("only hashed build files and known static icons are cached", () => {
  assert.equal(get("/assets/index-Bx12abCD.js"), "asset");
  assert.equal(get("/assets/app-9f8e.css"), "asset");
  assert.equal(get("/assets/index-Bx12abCD.js?v=2"), "network-only", "query strings are not cached");
  assert.equal(get("/favicon.svg"), "static");
  assert.equal(get("/offline.html"), "static");
  assert.equal(get("/favicon.svg?v=1"), "network-only");
  assert.equal(get("/sw.js"), "network-only");
});

test("Google Fonts use the font cache", () => {
  assert.equal(
    sw.strategyFor({ method: "GET", url: "https://fonts.gstatic.com/s/inter/v1.woff2", mode: "cors", headers: new Headers() }, ORIGIN),
    "font",
  );
});

test("cacheable() refuses private, no-store, cookie-setting, and non-200 responses", () => {
  assert.equal(sw.cacheable(new Response("ok", { status: 200 })), true);
  assert.equal(sw.cacheable(new Response("ok", { status: 200, headers: { "cache-control": "public, max-age=31536000, immutable" } })), true);
  assert.equal(sw.cacheable(new Response("ok", { status: 200, headers: { "cache-control": "no-store" } })), false);
  assert.equal(sw.cacheable(new Response("ok", { status: 200, headers: { "cache-control": "private, max-age=60" } })), false);
  assert.equal(sw.cacheable(new Response("ok", { status: 200, headers: { "set-cookie": "a=b" } })), false);
  assert.equal(sw.cacheable(new Response("nope", { status: 404 })), false);
  assert.equal(sw.cacheable(new Response("partial", { status: 206 })), false);
  assert.equal(sw.cacheable(null as unknown as Response), false);
});

test("caches are namespaced and versioned so activate can drop old ones", () => {
  assert.match(sw.SHELL_CACHE, /^nidus-shell-/);
  assert.match(sw.ASSET_CACHE, /^nidus-assets-/);
  assert.ok(sw.SHELL_CACHE.endsWith(sw.VERSION) && sw.ASSET_CACHE.endsWith(sw.VERSION));
});

test("a redirected offline page is stored as a plain response (navigations reject redirected ones)", async () => {
  const plain = new Response("ok", { status: 200 });
  assert.equal(await sw.unredirect(plain), plain, "non-redirected responses pass through untouched");
  assert.equal(await sw.unredirect(undefined), undefined);
  const redirected = {
    redirected: true,
    status: 200,
    statusText: "OK",
    headers: new Headers({ "content-type": "text/html; charset=utf-8" }),
    blob: async () => new Blob(["<h1>Offline</h1>"]),
  } as unknown as Response;
  const copy = await sw.unredirect(redirected);
  assert.ok(copy);
  assert.equal(copy.redirected, false);
  assert.equal(copy.status, 200);
  assert.equal(copy.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(await copy.text(), "<h1>Offline</h1>");
});

test("a network-only navigation uses its preload instead of fetching again", async () => {
  // The Microsoft callback is one-time: a second request ended in state_mismatch.
  let fetches = 0;
  const fetchImpl = async () => {
    fetches += 1;
    return new Response("again");
  };
  const preloaded = new Response(null, { status: 302 });
  const event = { request: { mode: "navigate" }, preloadResponse: Promise.resolve(preloaded) };
  assert.equal(sw.needsPassThrough(event), true);
  assert.equal(await sw.passThrough(event, fetchImpl), preloaded);
  assert.equal(fetches, 0, "the callback reached the server once");

  // No preload (not enabled yet, or the browser skipped it): fetch once.
  const plain = { request: { mode: "navigate" }, preloadResponse: Promise.resolve(undefined) };
  assert.equal(await (await sw.passThrough(plain, fetchImpl)).text(), "again");
  assert.equal(fetches, 1);
});

test("non-navigation network-only requests keep the browser default", () => {
  assert.equal(sw.needsPassThrough({ request: { mode: "cors" }, preloadResponse: Promise.resolve(undefined) }), false);
  assert.equal(sw.needsPassThrough({ request: { mode: "navigate" } }), false);
});
