import type { GenericQueryCtx } from "convex/server";

import { components } from "../_generated/api";
import type { DataModel, Id } from "../_generated/dataModel";
import { STRIPE_PRICE_LOOKUP_KEY, SUBSCRIPTION_INTERVAL } from "./constants";
import { subscribedState, subscriptionPhase } from "./subscription";
import type { SubscriptionInterval, UserSubscription } from "./types";

/**
 * Get subscription status for a user by querying the Stripe component's subscriptions table.
 */
export const getSubscriptionStatusForUser = async (
  ctx: GenericQueryCtx<DataModel>,
  userId: Id<"users">
): Promise<UserSubscription> => {
  // Query the Stripe component's subscriptions by userId
  const subscriptions = await ctx.runQuery(
    components.stripe.public.listSubscriptionsByUserId,
    { userId }
  );

  // A subscription with Pro access takes priority over one that needs a payment
  const activeSubscription =
    subscriptions.find((sub) => subscriptionPhase(sub.status) === "access") ??
    subscriptions.find((sub) => subscriptionPhase(sub.status) === "paymentDue");

  if (!activeSubscription) {
    return { state: "free" };
  }

  // Determine interval and product key from price lookup key in metadata
  // or fall back to price interval from the subscription
  const priceLookupKey = activeSubscription.metadata?.priceLookupKey as
    | string
    | undefined;

  // Default to monthly
  const interval: SubscriptionInterval =
    priceLookupKey === STRIPE_PRICE_LOOKUP_KEY.PRO_YEARLY
      ? SUBSCRIPTION_INTERVAL.YEAR
      : SUBSCRIPTION_INTERVAL.MONTH;

  // Convert currentPeriodEnd timestamp to ISO string
  const currentPeriodEnd = activeSubscription.currentPeriodEnd
    ? new Date(activeSubscription.currentPeriodEnd * 1000).toISOString()
    : null;

  return {
    currentPeriodEnd,
    interval,
    state: subscribedState(activeSubscription),
    stripeStatus: activeSubscription.status,
  };
};

/**
 * Create a SHA-256 hash of the input data using Web Crypto API.
 * Works in browsers, Cloudflare Workers, Convex runtime, and Node.js 15+.
 * Returns a truncated 16-character hex string for URL-friendly use.
 */
const createSha256Hash = async (data: string): Promise<string> => {
  // Encode the string as a Uint8Array (UTF-8)
  const encoder = new TextEncoder().encode(data);
  // Hash the message using SHA-256
  const hashBuffer = await crypto.subtle.digest("SHA-256", encoder);

  // Convert the ArrayBuffer to a hexadecimal string
  const hashArray = [...new Uint8Array(hashBuffer)];
  const hashHex = hashArray
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return hashHex.slice(0, 16);
};

/**
 * Create a deterministic hash of subscription state.
 * Used to detect if subscription has changed (e.g., webhook updated it).
 */
export const createSubscriptionHash = (
  subscription: UserSubscription
): Promise<string> =>
  // The list fixes the order, which `runQuery` does not keep
  createSha256Hash(
    JSON.stringify(subscription, [
      "currentPeriodEnd",
      "interval",
      "state",
      "stripeStatus",
    ])
  );
