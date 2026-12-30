/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth_actions from "../auth/actions.js";
import type * as auth_constants from "../auth/constants.js";
import type * as auth_events from "../auth/events.js";
import type * as auth_helpers from "../auth/helpers.js";
import type * as auth_index from "../auth/index.js";
import type * as auth_passwords from "../auth/passwords.js";
import type * as auth_proofs from "../auth/proofs.js";
import type * as auth_types from "../auth/types.js";
import type * as auth_validation from "../auth/validation.js";
import type * as auth_workos from "../auth/workos.js";
import type * as billing_actions from "../billing/actions.js";
import type * as billing_constants from "../billing/constants.js";
import type * as billing_emails from "../billing/emails.js";
import type * as billing_events from "../billing/events.js";
import type * as billing_helpers from "../billing/helpers.js";
import type * as billing_index from "../billing/index.js";
import type * as billing_mutations from "../billing/mutations.js";
import type * as billing_queries from "../billing/queries.js";
import type * as billing_stripe from "../billing/stripe.js";
import type * as billing_subscription from "../billing/subscription.js";
import type * as billing_types from "../billing/types.js";
import type * as billing_validation from "../billing/validation.js";
import type * as crons from "../crons.js";
import type * as emails_actions from "../emails/actions.js";
import type * as emails_cloudflare from "../emails/cloudflare.js";
import type * as emails_events from "../emails/events.js";
import type * as emails_status from "../emails/status.js";
import type * as emails_validation from "../emails/validation.js";
import type * as env from "../env.js";
import type * as errors_constants from "../errors/constants.js";
import type * as health from "../health.js";
import type * as http from "../http.js";
import type * as log from "../log.js";
import type * as ratelimiter from "../ratelimiter.js";
import type * as services from "../services.js";
import type * as users_actions from "../users/actions.js";
import type * as users_constants from "../users/constants.js";
import type * as users_deletion from "../users/deletion.js";
import type * as users_mutations from "../users/mutations.js";
import type * as users_queries from "../users/queries.js";
import type * as users_validation from "../users/validation.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "auth/actions": typeof auth_actions;
  "auth/constants": typeof auth_constants;
  "auth/events": typeof auth_events;
  "auth/helpers": typeof auth_helpers;
  "auth/index": typeof auth_index;
  "auth/passwords": typeof auth_passwords;
  "auth/proofs": typeof auth_proofs;
  "auth/types": typeof auth_types;
  "auth/validation": typeof auth_validation;
  "auth/workos": typeof auth_workos;
  "billing/actions": typeof billing_actions;
  "billing/constants": typeof billing_constants;
  "billing/emails": typeof billing_emails;
  "billing/events": typeof billing_events;
  "billing/helpers": typeof billing_helpers;
  "billing/index": typeof billing_index;
  "billing/mutations": typeof billing_mutations;
  "billing/queries": typeof billing_queries;
  "billing/stripe": typeof billing_stripe;
  "billing/subscription": typeof billing_subscription;
  "billing/types": typeof billing_types;
  "billing/validation": typeof billing_validation;
  crons: typeof crons;
  "emails/actions": typeof emails_actions;
  "emails/cloudflare": typeof emails_cloudflare;
  "emails/events": typeof emails_events;
  "emails/status": typeof emails_status;
  "emails/validation": typeof emails_validation;
  env: typeof env;
  "errors/constants": typeof errors_constants;
  health: typeof health;
  http: typeof http;
  log: typeof log;
  ratelimiter: typeof ratelimiter;
  services: typeof services;
  "users/actions": typeof users_actions;
  "users/constants": typeof users_constants;
  "users/deletion": typeof users_deletion;
  "users/mutations": typeof users_mutations;
  "users/queries": typeof users_queries;
  "users/validation": typeof users_validation;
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
  cloudflareEmail: import("convex-cloudflare-email/_generated/component.js").ComponentApi<"cloudflareEmail">;
  workOSAuthKit: import("@convex-dev/workos-authkit/_generated/component.js").ComponentApi<"workOSAuthKit">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
  stripe: import("@convex-dev/stripe/_generated/component.js").ComponentApi<"stripe">;
};
