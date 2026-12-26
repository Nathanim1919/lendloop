/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as crons from "../crons.js";
import type * as http from "../http.js";
import type * as lib_dates from "../lib/dates.js";
import type * as lib_functions from "../lib/functions.js";
import type * as lib_hmac from "../lib/hmac.js";
import type * as lib_loans from "../lib/loans.js";
import type * as lib_n8n from "../lib/n8n.js";
import type * as lib_notifications from "../lib/notifications.js";
import type * as lib_toolOptions from "../lib/toolOptions.js";
import type * as lib_tools from "../lib/tools.js";
import type * as loans from "../loans.js";
import type * as n8n from "../n8n.js";
import type * as notifications from "../notifications.js";
import type * as seed from "../seed.js";
import type * as settings from "../settings.js";
import type * as tools from "../tools.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  crons: typeof crons;
  http: typeof http;
  "lib/dates": typeof lib_dates;
  "lib/functions": typeof lib_functions;
  "lib/hmac": typeof lib_hmac;
  "lib/loans": typeof lib_loans;
  "lib/n8n": typeof lib_n8n;
  "lib/notifications": typeof lib_notifications;
  "lib/toolOptions": typeof lib_toolOptions;
  "lib/tools": typeof lib_tools;
  loans: typeof loans;
  n8n: typeof n8n;
  notifications: typeof notifications;
  seed: typeof seed;
  settings: typeof settings;
  tools: typeof tools;
  users: typeof users;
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

export declare const components: {};
