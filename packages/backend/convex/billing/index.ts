import { StripeSubscriptions } from "@convex-dev/stripe";

import { components } from "../_generated/api";
import { STRIPE_API_VERSION } from "./constants";

/**
 * Needs STRIPE_SECRET_KEY (sk_test_... or sk_live_...), STRIPE_WEBHOOK_SECRET
 * (whsec_...) and STRIPE_PORTAL_CONFIGURATION_ID, the customer portal
 * configuration (bpc_...).
 */
export const stripe = new StripeSubscriptions(components.stripe, {
  apiVersion: STRIPE_API_VERSION,
});

/**
 * Client-safe exports, without "use node" dependencies. Import server-only
 * exports, such as actions, queries and helpers, from their own files.
 */
export * from "./constants";
export * from "./subscription";
export * from "./types";
export * from "./validation";
