import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { withSecurityHeaders } from "~/lib/security-headers";

/** Server functions only accept same-origin calls (Start's default, kept now that this file exists). */
const csrf = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === "serverFn" });

/** Every Worker response (pages, server functions, /api, /scim, /files) gets the security headers. */
const securityHeaders = createMiddleware().server(async ({ next, request }) => {
  const result = await next();
  result.response = withSecurityHeaders(result.response, new URL(request.url).protocol);
  return result;
});

export const startInstance = createStart(() => ({
  requestMiddleware: [csrf, securityHeaders],
}));
