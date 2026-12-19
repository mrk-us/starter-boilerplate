import { StripeSubscriptions } from "@convex-dev/stripe";

import { components } from "../_generated/api";
import { STRIPE_API_VERSION } from "./constants";

export const stripe = new StripeSubscriptions(components.stripe, {
  apiVersion: STRIPE_API_VERSION,
});

// Client-safe exports only; keep "use node" modules out of this barrel.
export * from "./constants";
export * from "./subscription";
export * from "./types";
export * from "./validation";
