import { v } from "convex/values";

import { internalQuery, query } from "../_generated/server";
import { getAuthenticatedUser, requireUser } from "../auth/helpers";
import schema from "../schema";
import {
  createSubscriptionHash,
  getSubscriptionStatusForUser,
} from "./helpers";
import { subscriptionSchema } from "./validation";

export const requireCurrentUserForBilling = internalQuery({
  args: {},
  handler: async (ctx, _args) => {
    const user = await requireUser(ctx);

    return {
      _id: user._id,
      email: user.email,
      stripeCustomerId: user.stripeCustomerId,
    };
  },
});

export const getSubscriptionStatusByUserId = internalQuery({
  args: {
    userId: v.id("users"),
  },
  handler: (ctx, args) => getSubscriptionStatusForUser(ctx, args.userId),
  returns: subscriptionSchema,
});

export const getSubscriptionHash = query({
  args: {},
  handler: async (ctx) => {
    const user = await getAuthenticatedUser(ctx);

    if (!user) {
      return null;
    }

    const subscription = await getSubscriptionStatusForUser(ctx, user._id);
    return await createSubscriptionHash(subscription);
  },
  returns: v.union(v.string(), v.null()),
});

// More than a page of unresolved failures is an outage to fix in Stripe first
const UNRESOLVED_FAILURES_LIMIT = 100;

export const listUnresolvedBillingCleanupFailures = internalQuery({
  args: {},
  handler: (ctx) =>
    ctx.db
      .query("billingCleanupFailures")
      .withIndex("by_resolvedAt_and_failedAt", (q) =>
        q.eq("resolvedAt", undefined)
      )
      .order("asc")
      .take(UNRESOLVED_FAILURES_LIMIT),
  returns: v.array(schema.doc("billingCleanupFailures")),
});
