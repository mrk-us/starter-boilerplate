import { APP_NAME } from "@repo/config";
import { v } from "convex/values";

import { components, internal } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";
import { internalMutation } from "../_generated/server";
import { fromAddress, resend } from "../emails/index";
import {
  BILLING_LOCK_DURATION_MS,
  ENDED_SUBSCRIPTION_STATUSES,
} from "./constants";

/**
 * Internal mutation: Update user's Stripe customer ID
 */
export const updateStripeCustomerId = internalMutation({
  args: {
    stripeCustomerId: v.string(),
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.userId, {
      stripeCustomerId: args.stripeCustomerId,
    });
    return { success: true };
  },
});

/**
 * Internal mutation: Take the user's billing lock.
 * Returns the lock's expiry, which releases it, or null while another action
 * holds it.
 */
export const claimBillingLock = internalMutation({
  args: {
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    // Convex fixes Date.now() for the whole transaction
    const now = Date.now();

    if (!user || (user.billingLockExpiresAt ?? 0) > now) {
      return null;
    }

    const expiresAt = now + BILLING_LOCK_DURATION_MS;
    await ctx.db.patch(user._id, { billingLockExpiresAt: expiresAt });
    return expiresAt;
  },
  returns: v.union(v.number(), v.null()),
});

/**
 * Internal mutation: Release the user's billing lock, unless it expired and
 * another action took it since. Account deletion can remove the user first.
 */
export const releaseBillingLock = internalMutation({
  args: {
    expiresAt: v.number(),
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);

    if (user?.billingLockExpiresAt === args.expiresAt) {
      await ctx.db.patch(user._id, { billingLockExpiresAt: undefined });
    }

    return null;
  },
  returns: v.null(),
});

const proWelcomeSent = async (
  ctx: MutationCtx,
  stripeSubscriptionId: string
) => {
  const welcome = await ctx.db
    .query("proWelcomes")
    .withIndex("stripeSubscriptionId", (q) =>
      q.eq("stripeSubscriptionId", stripeSubscriptionId)
    )
    .unique();
  return welcome !== null;
};

/**
 * Internal mutation: Schedule the welcome to Pro email once per subscription.
 * Stripe can deliver a webhook more than once, a subscription can return to
 * active after a payment issue, and a webhook can arrive for a user who was
 * deleted. None of these is a failure, so Stripe must not retry them.
 */
export const sendProWelcomeEmailOnce = internalMutation({
  args: {
    stripeSubscriptionId: v.string(),
    userId: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = ctx.db.normalizeId("users", args.userId);
    const user = userId && (await ctx.db.get(userId));

    if (!user || (await proWelcomeSent(ctx, args.stripeSubscriptionId))) {
      return;
    }

    await ctx.scheduler.runAfter(
      0,
      internal.billing.emails.sendWelcomeToProEmail,
      {
        name: user.name,
        stripeSubscriptionId: args.stripeSubscriptionId,
        userId: user._id,
      }
    );
  },
});

/**
 * Internal mutation: Queue the rendered welcome to Pro email to the user's
 * current address. The subscription is recorded in the same transaction, so a
 * failed enqueue leaves it unwelcomed, and two scheduled welcomes for one
 * subscription send one email.
 */
export const queueProWelcomeEmail = internalMutation({
  args: {
    html: v.string(),
    stripeSubscriptionId: v.string(),
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user || (await proWelcomeSent(ctx, args.stripeSubscriptionId))) {
      return;
    }

    await ctx.db.insert("proWelcomes", {
      stripeSubscriptionId: args.stripeSubscriptionId,
    });
    await resend.sendEmail(ctx, {
      from: fromAddress(),
      headers: [{ name: "X-Email-Category", value: "welcome_to_pro" }],
      html: args.html,
      subject: `Welcome to ${APP_NAME} Pro!`,
      to: user.email,
    });
  },
});

// The newest rows the component returns; a customer has a handful at most
const STORED_SUBSCRIPTIONS_LIMIT = 100;

/**
 * Internal mutation: Record that cancelDeletedUserBilling stopped for a
 * customer, with the subscriptions the Stripe component stores for it that
 * can still charge. An unresolved record for the customer is updated, so a
 * second failure leaves one record; a resolved one is kept and a new one made.
 */
export const recordBillingCleanupFailure = internalMutation({
  args: {
    attempts: v.number(),
    authId: v.string(),
    lastErrorSummary: v.string(),
    stripeCustomerId: v.string(),
  },
  handler: async (ctx, args) => {
    const stored = await ctx.runQuery(
      components.stripe.public.listSubscriptions,
      {
        limit: STORED_SUBSCRIPTIONS_LIMIT,
        stripeCustomerId: args.stripeCustomerId,
      }
    );
    const failure = {
      ...args,
      failedAt: Date.now(),
      subscriptionIds: stored
        .filter(({ status }) => !ENDED_SUBSCRIPTION_STATUSES.includes(status))
        .map(({ stripeSubscriptionId }) => stripeSubscriptionId),
    };

    const unresolved = await ctx.db
      .query("billingCleanupFailures")
      .withIndex("by_stripeCustomerId_and_resolvedAt", (q) =>
        q
          .eq("stripeCustomerId", args.stripeCustomerId)
          .eq("resolvedAt", undefined)
      )
      .first();

    if (unresolved) {
      // alertSentAt is cleared until this failure's own alert is queued
      await ctx.db.patch(unresolved._id, {
        ...failure,
        alertSentAt: undefined,
      });
      return { ...failure, failureId: unresolved._id };
    }

    const failureId = await ctx.db.insert("billingCleanupFailures", failure);
    return { ...failure, failureId };
  },
  returns: v.object({
    attempts: v.number(),
    authId: v.string(),
    failedAt: v.number(),
    failureId: v.id("billingCleanupFailures"),
    lastErrorSummary: v.string(),
    stripeCustomerId: v.string(),
    subscriptionIds: v.array(v.string()),
  }),
});

/**
 * Internal mutation: Note on a billing cleanup failure that its alert email
 * was queued, so the dashboard shows whether the owner was told.
 */
export const markBillingCleanupAlertSent = internalMutation({
  args: {
    failureId: v.id("billingCleanupFailures"),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.failureId, { alertSentAt: Date.now() });
    return null;
  },
  returns: v.null(),
});

/**
 * Internal mutation: Mark a billing cleanup failure handled once its billing
 * is cancelled in Stripe. Run it from the Convex dashboard. A second call
 * keeps the first time. Returns when it was resolved, or null for no record.
 */
export const resolveBillingCleanupFailure = internalMutation({
  args: {
    failureId: v.id("billingCleanupFailures"),
  },
  handler: async (ctx, args) => {
    const failure = await ctx.db.get(args.failureId);
    if (!failure) {
      return null;
    }
    if (failure.resolvedAt !== undefined) {
      return failure.resolvedAt;
    }
    const resolvedAt = Date.now();
    await ctx.db.patch(failure._id, { resolvedAt });
    return resolvedAt;
  },
  returns: v.union(v.number(), v.null()),
});
