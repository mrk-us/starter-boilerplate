import { v } from "convex/values";

/**
 * A person's subscription, as one of its states. A failed payment is
 * "paymentDue" even when the subscription is also set to cancel.
 */
export const subscriptionSchema = v.union(
  v.object({ state: v.literal("free") }),
  v.object({
    currentPeriodEnd: v.union(v.string(), v.null()),
    interval: v.union(v.literal("month"), v.literal("year")),
    state: v.union(
      v.literal("active"),
      v.literal("cancelling"),
      v.literal("paymentDue")
    ),
    stripeStatus: v.string(),
  })
);
