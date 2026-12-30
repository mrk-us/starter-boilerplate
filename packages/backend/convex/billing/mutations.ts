import { APP_NAME } from "@repo/config";
import { vEmailId } from "convex-cloudflare-email";
import { v } from "convex/values";

import { components, internal } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";
import { internalMutation } from "../_generated/server";
import { email, queueEmail } from "../emails/cloudflare";
import { outcome } from "../emails/status";
import { log } from "../log";
import { BILLING_LOCK_DURATION_MS } from "./constants";
import { canStillCharge } from "./subscription";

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
    await queueEmail(ctx, {
      category: "welcome_to_pro",
      html: args.html,
      subject: `Welcome to ${APP_NAME} Pro!`,
      to: user.email,
    });
  },
});

// The newest rows the component returns; a customer has a handful at most
const STORED_SUBSCRIPTIONS_LIMIT = 100;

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
        .filter(canStillCharge)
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
      // alertSentAt is cleared until Cloudflare accepts this failure's alert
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

export const queueBillingCleanupAlert = internalMutation({
  args: {
    failedAt: v.number(),
    failureId: v.optional(v.id("billingCleanupFailures")),
    html: v.string(),
    subject: v.string(),
    text: v.string(),
    to: v.string(),
  },
  handler: async (ctx, { failureId, failedAt, ...message }) => {
    const emailId = await queueEmail(ctx, {
      ...message,
      category: "billing_cleanup_failure",
    });
    if (failureId) {
      await ctx.scheduler.runAfter(
        5000,
        internal.billing.mutations.checkBillingCleanupAlert,
        { emailId, failedAt, failureId, recipient: message.to }
      );
    }
  },
});

export const checkBillingCleanupAlert = internalMutation({
  args: {
    emailId: vEmailId,
    failedAt: v.number(),
    failureId: v.id("billingCleanupFailures"),
    recipient: v.string(),
  },
  handler: async (ctx, args) => {
    const failure = await ctx.db.get("billingCleanupFailures", args.failureId);
    if (
      failure?.failedAt !== args.failedAt ||
      failure.alertSentAt !== undefined
    ) {
      return;
    }
    const status = await email.getStatus(ctx, args.emailId);
    if (!status) {
      log.error("Billing alert missing from email history", args.emailId);
      return;
    }
    const result = outcome(status, args.recipient);
    if (result === "pending" || result === "sending") {
      await ctx.scheduler.runAt(
        Math.max(Date.now() + 30_000, status.nextAttemptAt ?? 0),
        internal.billing.mutations.checkBillingCleanupAlert,
        args
      );
      return;
    }
    if (result === "delivered" || result === "queued") {
      await ctx.db.patch("billingCleanupFailures", args.failureId, {
        alertSentAt: status.completedAt ?? status.updatedAt,
      });
      return;
    }
    log
      .with({ emailId: args.emailId, failureId: args.failureId, result })
      .error(
        "Could not confirm the billing cleanup alert. Check Cloudflare before retrying."
      );
  },
});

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
