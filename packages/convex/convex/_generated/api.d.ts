/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as alerts from "../alerts.js";
import type * as alertsDispatch from "../alertsDispatch.js";
import type * as assets from "../assets.js";
import type * as attachments from "../attachments.js";
import type * as auth from "../auth.js";
import type * as authz from "../authz.js";
import type * as categories from "../categories.js";
import type * as counts from "../counts.js";
import type * as crons from "../crons.js";
import type * as custody from "../custody.js";
import type * as discovery from "../discovery.js";
import type * as discrepancies from "../discrepancies.js";
import type * as entra from "../entra.js";
import type * as entraConfig from "../entraConfig.js";
import type * as http from "../http.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_company from "../lib/company.js";
import type * as lib_companyRequest from "../lib/companyRequest.js";
import type * as lib_discoveryFetch from "../lib/discoveryFetch.js";
import type * as lib_discoveryIngest from "../lib/discoveryIngest.js";
import type * as lib_discoveryModel from "../lib/discoveryModel.js";
import type * as lib_discoverySettings from "../lib/discoverySettings.js";
import type * as lib_discrepancy from "../lib/discrepancy.js";
import type * as lib_entraSettings from "../lib/entraSettings.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_freshdeskAuth from "../lib/freshdeskAuth.js";
import type * as lib_freshdeskFetch from "../lib/freshdeskFetch.js";
import type * as lib_freshdeskIngest from "../lib/freshdeskIngest.js";
import type * as lib_freshdeskModel from "../lib/freshdeskModel.js";
import type * as lib_freshdeskSettings from "../lib/freshdeskSettings.js";
import type * as lib_grants from "../lib/grants.js";
import type * as lib_identify from "../lib/identify.js";
import type * as lib_intunePrimaryUser from "../lib/intunePrimaryUser.js";
import type * as lib_localDevBypass from "../lib/localDevBypass.js";
import type * as lib_seed from "../lib/seed.js";
import type * as lib_signatureEvidence from "../lib/signatureEvidence.js";
import type * as locations from "../locations.js";
import type * as notifications from "../notifications.js";
import type * as notificationsPush from "../notificationsPush.js";
import type * as operations from "../operations.js";
import type * as operatorSignIn from "../operatorSignIn.js";
import type * as ownerRecovery from "../ownerRecovery.js";
import type * as people from "../people.js";
import type * as platform from "../platform.js";
import type * as platformConsole from "../platformConsole.js";
import type * as platformNotice from "../platformNotice.js";
import type * as reporting from "../reporting.js";
import type * as scan from "../scan.js";
import type * as stock from "../stock.js";
import type * as support from "../support.js";
import type * as system from "../system.js";
import type * as tenants from "../tenants.js";
import type * as validators from "../validators.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  alerts: typeof alerts;
  alertsDispatch: typeof alertsDispatch;
  assets: typeof assets;
  attachments: typeof attachments;
  auth: typeof auth;
  authz: typeof authz;
  categories: typeof categories;
  counts: typeof counts;
  crons: typeof crons;
  custody: typeof custody;
  discovery: typeof discovery;
  discrepancies: typeof discrepancies;
  entra: typeof entra;
  entraConfig: typeof entraConfig;
  http: typeof http;
  "lib/access": typeof lib_access;
  "lib/audit": typeof lib_audit;
  "lib/company": typeof lib_company;
  "lib/companyRequest": typeof lib_companyRequest;
  "lib/discoveryFetch": typeof lib_discoveryFetch;
  "lib/discoveryIngest": typeof lib_discoveryIngest;
  "lib/discoveryModel": typeof lib_discoveryModel;
  "lib/discoverySettings": typeof lib_discoverySettings;
  "lib/discrepancy": typeof lib_discrepancy;
  "lib/entraSettings": typeof lib_entraSettings;
  "lib/errors": typeof lib_errors;
  "lib/freshdeskAuth": typeof lib_freshdeskAuth;
  "lib/freshdeskFetch": typeof lib_freshdeskFetch;
  "lib/freshdeskIngest": typeof lib_freshdeskIngest;
  "lib/freshdeskModel": typeof lib_freshdeskModel;
  "lib/freshdeskSettings": typeof lib_freshdeskSettings;
  "lib/grants": typeof lib_grants;
  "lib/identify": typeof lib_identify;
  "lib/intunePrimaryUser": typeof lib_intunePrimaryUser;
  "lib/localDevBypass": typeof lib_localDevBypass;
  "lib/seed": typeof lib_seed;
  "lib/signatureEvidence": typeof lib_signatureEvidence;
  locations: typeof locations;
  notifications: typeof notifications;
  notificationsPush: typeof notificationsPush;
  operations: typeof operations;
  operatorSignIn: typeof operatorSignIn;
  ownerRecovery: typeof ownerRecovery;
  people: typeof people;
  platform: typeof platform;
  platformConsole: typeof platformConsole;
  platformNotice: typeof platformNotice;
  reporting: typeof reporting;
  scan: typeof scan;
  stock: typeof stock;
  support: typeof support;
  system: typeof system;
  tenants: typeof tenants;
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
