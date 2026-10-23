/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as assets from "../assets.js";
import type * as auth from "../auth.js";
import type * as authz from "../authz.js";
import type * as entra from "../entra.js";
import type * as entraConfig from "../entraConfig.js";
import type * as http from "../http.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_entraSettings from "../lib/entraSettings.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_grants from "../lib/grants.js";
import type * as lib_localDevBypass from "../lib/localDevBypass.js";
import type * as lib_seed from "../lib/seed.js";
import type * as system from "../system.js";
import type * as validators from "../validators.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  assets: typeof assets;
  auth: typeof auth;
  authz: typeof authz;
  entra: typeof entra;
  entraConfig: typeof entraConfig;
  http: typeof http;
  "lib/access": typeof lib_access;
  "lib/audit": typeof lib_audit;
  "lib/entraSettings": typeof lib_entraSettings;
  "lib/errors": typeof lib_errors;
  "lib/grants": typeof lib_grants;
  "lib/localDevBypass": typeof lib_localDevBypass;
  "lib/seed": typeof lib_seed;
  system: typeof system;
  validators: typeof validators;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  betterAuth: import("@convex-dev/better-auth/_generated/component.js").ComponentApi<"betterAuth">;
};
