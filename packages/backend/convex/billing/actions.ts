"use node";

import { HOUR } from "@convex-dev/rate-limiter";
import { tryCatchRaw } from "@repo/shared";
import { ConvexError, v } from "convex/values";
import type Stripe from "stripe";

import { components, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx } from "../_generated/server";
import { action, internalAction } from "../_generated/server";
import { requireAuthId } from "../auth/helpers";
import { appUrl, readEnv } from "../env";
import { ERROR_CODE, ERROR_MESSAGE } from "../errors/constants";
import { log } from "../log";
import { assertWithinRateLimit, rateLimiter } from "../ratelimiter";
import { ExternalServiceError } from "../services";
import {
  BILLING_ERROR_CODE,
  ENDED_SUBSCRIPTION_STATUSES,
  PRO_SUBSCRIPTION_STATUSES,
  STRIPE_PRICE_LOOKUP_KEY,
} from "./constants";
import { sendBillingCleanupAlert } from "./emails";
import { createSubscriptionHash } from "./helpers";
import { stripe } from "./index";
import {
  billingFailureSummary,
  callStripe,
  isIncompleteSubscriptionRefusal,
  stripeApi,
  stripeErrorToConvexError,
} from "./stripe";

/**
 * Run a billing action's work and answer a Stripe failure with a
 * `ConvexError` per reason. Errors the work throws itself, such as a
 * `ConvexError`, pass through unchanged.
 */
const withStripeErrors = async <A>(run: () => Promise<A>): Promise<A> => {
  try {
    return await run();
  } catch (error) {
    throw error instanceof ExternalServiceError
      ? stripeErrorToConvexError(error)
      : error;
  }
};

/** Billing calls that reach Stripe: 20 per hour per user. */
const limitBilling = async (ctx: ActionCtx, authId: string) => {
  assertWithinRateLimit(
    await rateLimiter.limit(ctx, "billing", {
      config: { capacity: 10, kind: "token bucket", period: HOUR, rate: 20 },
      key: authId,
    })
  );
};

const invalidReturnUrl = () =>
  new ConvexError({
    code: ERROR_CODE.INVALID_INPUT,
    message: "Stripe can only return to a page of this app",
  });

/**
 * Parse a page that Stripe sends the visitor back to. Only the app's own
 * pages pass: anyone can share a Checkout or portal link, so another
 * destination would turn Stripe's page into a trusted redirect.
 */
export const appPage = (url: string) => {
  const { data: page, ok } = tryCatchRaw(() => new URL(url));
  if (!ok || page.origin !== new URL(appUrl()).origin) {
    throw invalidReturnUrl();
  }
  return page;
};

/**
 * Look up a Stripe price by its lookup key
 */
const priceIdByLookupKey = async (lookupKey: string) => {
  const prices = await stripeApi.listPrices({
    active: true,
    lookup_keys: [lookupKey],
  });

  const [price] = prices.data;

  if (!price) {
    throw new ConvexError({
      code: BILLING_ERROR_CODE.CHECKOUT_FAILED,
      message: ERROR_MESSAGE.UNKNOWN,
    });
  }

  return price.id;
};

/**
 * The user's Stripe customer: the one stored on the user, else the Stripe
 * component's customer for the user, else a new one, stored on the user.
 * Customers match by user ID only: an email match is not proof of ownership.
 */
const stripeCustomerIdFor = async (
  ctx: ActionCtx,
  userInfo: {
    _id: Id<"users">;
    email: string;
    stripeCustomerId?: string | null;
  }
) => {
  if (userInfo.stripeCustomerId) {
    return userInfo.stripeCustomerId;
  }

  const existingCustomer = await ctx.runQuery(
    components.stripe.public.getCustomerByUserId,
    { userId: userInfo._id }
  );

  const createCustomer = async () => {
    const created = await callStripe("createCustomer", () =>
      stripe.createCustomer(ctx, {
        email: userInfo.email,
        idempotencyKey: userInfo._id,
        metadata: { userId: userInfo._id },
      })
    );
    return created.customerId;
  };
  const customerId =
    existingCustomer?.stripeCustomerId ?? (await createCustomer());

  // Cache the customer ID on the user record for future calls
  await ctx.runMutation(internal.billing.mutations.updateStripeCustomerId, {
    stripeCustomerId: customerId,
    userId: userInfo._id,
  });

  return customerId;
};

/**
 * List every subscription of the customer directly from Stripe, across all
 * pages. Component rows depend on webhook delivery, so they can be late or
 * missing, and ended subscriptions can fill the first page.
 */
const listStripeSubscriptions = (customerId: string) =>
  stripeApi.listSubscriptions({
    customer: customerId,
    limit: 100,
    status: "all",
  });

const canStillCharge = (subscription: { readonly status: string }) =>
  !ENDED_SUBSCRIPTION_STATUSES.includes(subscription.status);

/**
 * Save subscriptions read from Stripe as the webhook would: the first mutation
 * inserts a missing row, the second updates one. The component skips updates
 * older than its newest webhook, so the read counts as one second before it
 * started: a webhook from then on may hold a change the read missed.
 */
const saveSubscriptions = async (
  ctx: ActionCtx,
  subscriptions: Stripe.Subscription[],
  readStartedAtMillis: number
) => {
  await Promise.all(
    subscriptions.map(async (subscription) => {
      const [item] = subscription.items.data;
      const values = {
        cancelAt: subscription.cancel_at ?? undefined,
        cancelAtPeriodEnd: subscription.cancel_at_period_end,
        currentPeriodEnd: item?.current_period_end ?? 0,
        metadata: subscription.metadata,
        quantity: item?.quantity ?? 1,
        status: subscription.status,
        stripeSubscriptionId: subscription.id,
      };
      const eventCreated = Math.floor(readStartedAtMillis / 1000) - 1;
      const stripeCustomerId =
        typeof subscription.customer === "string"
          ? subscription.customer
          : subscription.customer.id;

      await ctx.runMutation(
        components.stripe.private.handleSubscriptionCreated,
        {
          ...values,
          eventCreated,
          priceId: item?.price.id ?? "",
          stripeCustomerId,
        }
      );
      await ctx.runMutation(
        components.stripe.private.handleSubscriptionUpdated,
        { ...values, eventCreated, priceId: item?.price.id, stripeCustomerId }
      );
    })
  );
};

/**
 * Expire the customer's open Checkout sessions, so that an older tab cannot
 * complete a second subscription. A session that completed first has already
 * created its subscription.
 */
const expireOpenCheckoutSessions = async (customerId: string) => {
  const sessions = await stripeApi.listCheckoutSessions({
    customer: customerId,
    limit: 100,
    status: "open",
  });

  await Promise.all(
    sessions.map(async (session) => {
      try {
        await stripeApi.expireCheckoutSession(session.id);
      } catch (error) {
        // Stripe returns HTTP 400 if the session completed or expired after
        // listing; continue so the following subscription list catches any
        // subscription it created.
        const completedMeanwhile =
          error instanceof ExternalServiceError &&
          error.reason._tag === "Refused" &&
          error.reason.status === 400;
        if (!completedMeanwhile) {
          throw error;
        }
      }
    })
  );
};

/**
 * Run `run` under the user's billing lock and release it however `run` ends;
 * while another action holds it, throw without running. Checkout and account
 * deletion take it: two at once could each find no session or subscription and
 * leave two payable sessions, or one outliving the account.
 */
export const withBillingLock = async <A>(
  ctx: ActionCtx,
  userId: Id<"users">,
  run: () => Promise<A>
): Promise<A> => {
  const expiresAt = await ctx.runMutation(
    internal.billing.mutations.claimBillingLock,
    { userId }
  );
  if (expiresAt === null) {
    throw new ConvexError({
      code: BILLING_ERROR_CODE.BILLING_CHANGE_IN_PROGRESS,
      message:
        "Another checkout or account change is in progress. Try again in a few minutes.",
    });
  }
  const release = () =>
    ctx.runMutation(internal.billing.mutations.releaseBillingLock, {
      expiresAt,
      userId,
    });
  let result: A;
  try {
    result = await run();
  } catch (error) {
    // `run`'s error reaches the caller even when the release fails too: that
    // failure is only logged, and the lock expires by itself.
    try {
      await release();
    } catch (releaseError) {
      log
        .with({ userId })
        .error(
          "[withBillingLock] Failed to release the billing lock, which expires by itself:",
          releaseError
        );
    }
    throw error;
  }
  // After a success, a failed release reaches the caller.
  await release();
  return result;
};

/**
 * Expire the customer's open Checkout sessions, then cancel every subscription
 * that can still charge them; sessions go first, so none can create a
 * subscription after the list was read. A failed Stripe call rejects with its
 * ExternalServiceError.
 */
const endStripeBilling = async (stripeCustomerId: string) => {
  await expireOpenCheckoutSessions(stripeCustomerId);
  const subscriptions = await listStripeSubscriptions(stripeCustomerId);
  await Promise.all(
    subscriptions
      .filter(canStillCharge)
      .map((subscription) => stripeApi.cancelSubscription(subscription.id))
  );
};

/**
 * End the customer's billing with endStripeBilling. Throws when a step fails,
 * so account deletion stops and the user is not charged without an account.
 */
export const cancelUserSubscriptions = async (
  stripeCustomerId: string | undefined
) => {
  if (!stripeCustomerId) {
    return;
  }
  try {
    await endStripeBilling(stripeCustomerId);
  } catch (error) {
    if (!(error instanceof ExternalServiceError)) {
      throw error;
    }
    log.error(
      "[cancelUserSubscriptions] Failed to cancel subscriptions:",
      error
    );
    throw new ConvexError({
      code: BILLING_ERROR_CODE.SUBSCRIPTION_CANCEL_FAILED,
      message:
        "We could not cancel your subscription, so your account was not deleted. Try again.",
    });
  }
};

/**
 * Generate checkout link for a subscription
 */
export const generateCheckoutLink = action({
  args: {
    cancelUrl: v.optional(v.string()),
    priceLookupKey: v.union(
      v.literal(STRIPE_PRICE_LOOKUP_KEY.PRO_MONTHLY),
      v.literal(STRIPE_PRICE_LOOKUP_KEY.PRO_YEARLY)
    ),
    successUrl: v.string(),
  },
  // The result comes from the user record that `internal` returns, and
  // `internal`'s type includes this function, so the type is written out
  handler: (ctx, args): Promise<{ url: string }> =>
    withStripeErrors(async () => {
      const authId = await requireAuthId(ctx);
      await limitBilling(ctx, authId);

      const userInfo = await ctx.runQuery(
        internal.billing.queries.requireCurrentUserForBilling
      );
      const successUrl = appPage(args.successUrl);
      const cancelUrl = appPage(args.cancelUrl ?? args.successUrl);

      const [priceId, customerId] = await Promise.all([
        priceIdByLookupKey(args.priceLookupKey),
        stripeCustomerIdFor(ctx, userInfo),
      ]);

      return await withBillingLock(ctx, userInfo._id, async () => {
        // Sessions expire before the subscription check, so that a session
        // completed meanwhile shows up as its subscription
        await expireOpenCheckoutSessions(customerId);

        // Stripe is the source of truth here, because a webhook can be late or lost.
        // Saving the rows also corrects a billing page that still shows Free.
        const readStartedAt = Date.now();
        const subscriptions = await listStripeSubscriptions(customerId);
        // An incomplete subscription has no first payment and expires by itself
        const hasSubscription = subscriptions.some(
          (subscription) =>
            canStillCharge(subscription) && subscription.status !== "incomplete"
        );
        if (hasSubscription) {
          await saveSubscriptions(ctx, subscriptions, readStartedAt);
          throw new ConvexError({
            code: BILLING_ERROR_CODE.ALREADY_SUBSCRIBED,
            message:
              "You already have a subscription. Manage it from this page.",
          });
        }

        const currentSubscription = await ctx.runQuery(
          internal.billing.queries.getSubscriptionStatusByUserId,
          { userId: userInfo._id }
        );

        // The success page compares this hash with the subscription it then
        // reads, to tell whether the checkout's webhook has arrived
        const preCheckoutHash =
          await createSubscriptionHash(currentSubscription);
        successUrl.searchParams.set("preCheckoutHash", preCheckoutHash);

        const session = await callStripe("createCheckoutSession", () =>
          stripe.createCheckoutSession(ctx, {
            cancelUrl: cancelUrl.toString(),
            customerId,
            mode: "subscription",
            priceId,
            subscriptionMetadata: {
              priceLookupKey: args.priceLookupKey,
              userId: userInfo._id,
            },
            successUrl: successUrl.toString(),
          })
        );

        if (!session.url) {
          throw new ConvexError({
            code: BILLING_ERROR_CODE.CHECKOUT_FAILED,
            message: "Failed to create checkout session",
          });
        }

        return { url: session.url };
      });
    }),
  returns: v.object({ url: v.string() }),
});

/**
 * Generate customer portal URL for managing subscription
 */
export const generateCustomerPortalUrl = action({
  args: {
    returnUrl: v.optional(v.string()),
  },
  handler: (ctx, args) =>
    withStripeErrors(async () => {
      const authId = await requireAuthId(ctx);
      await limitBilling(ctx, authId);

      const userInfo = await ctx.runQuery(
        internal.billing.queries.requireCurrentUserForBilling
      );

      const returnUrl = appPage(args.returnUrl ?? appUrl());
      const customerId = await stripeCustomerIdFor(ctx, userInfo);

      // Without it, the portal is Stripe's default one
      const portalConfigurationId = readEnv("STRIPE_PORTAL_CONFIGURATION_ID");
      const portalSession = await stripeApi.createPortalSession({
        ...(portalConfigurationId
          ? { configuration: portalConfigurationId }
          : {}),
        customer: customerId,
        return_url: returnUrl.toString(),
      });

      return { url: portalSession.url };
    }),
  returns: v.object({ url: v.string() }),
});

/**
 * Set a subscription to cancel at period end, or cancel it now when Stripe
 * refuses because it is incomplete: never paid, it has no period to finish.
 * The sync can show one paid seconds ago as incomplete, so Stripe's answer
 * decides; one synced as anything else has left incomplete for good.
 */
const cancelAtPeriodEndOrNow = async (
  syncedStatus: string,
  stripeSubscriptionId: string
) => {
  try {
    await stripeApi.cancelSubscriptionAtPeriodEnd(stripeSubscriptionId);
  } catch (error) {
    const incomplete =
      syncedStatus === "incomplete" &&
      error instanceof ExternalServiceError &&
      isIncompleteSubscriptionRefusal(error);
    if (!incomplete) {
      throw error;
    }
    await stripeApi.cancelSubscription(stripeSubscriptionId);
  }
};

/**
 * Cancel current subscription
 * Uses Stripe's cancel at period end by default
 */
export const cancelCurrentSubscription = action({
  args: {
    cancelImmediately: v.optional(v.boolean()),
  },
  handler: (ctx, args) =>
    withStripeErrors(async () => {
      const authId = await requireAuthId(ctx);
      await limitBilling(ctx, authId);

      const userInfo = await ctx.runQuery(
        internal.billing.queries.requireCurrentUserForBilling
      );

      const subscriptions = await ctx.runQuery(
        components.stripe.public.listSubscriptionsByUserId,
        { userId: userInfo._id }
      );

      // A customer can hold more than one subscription, such as from two
      // checkouts completed at once. Moving to Free must end all of them,
      // including a past-due one that Stripe keeps retrying.
      const liveSubscriptions = subscriptions.filter(canStillCharge);

      if (liveSubscriptions.length === 0) {
        throw new ConvexError({
          code: BILLING_ERROR_CODE.SUBSCRIPTION_CANCEL_FAILED,
          message: "No active subscription found",
        });
      }

      // Cancelling immediately revokes access now; cancelling at period end
      // lets the user keep access until the billing period ends.
      await Promise.all(
        liveSubscriptions.map(({ status, stripeSubscriptionId }) =>
          args.cancelImmediately
            ? stripeApi.cancelSubscription(stripeSubscriptionId)
            : cancelAtPeriodEndOrNow(status, stripeSubscriptionId)
        )
      );

      return null;
    }),
  returns: v.null(),
});

/**
 * Reactivate a subscription that was set to cancel at period end
 */
export const reactivateSubscription = action({
  args: {},
  handler: (ctx) =>
    withStripeErrors(async () => {
      const authId = await requireAuthId(ctx);
      await limitBilling(ctx, authId);

      const userInfo = await ctx.runQuery(
        internal.billing.queries.requireCurrentUserForBilling
      );

      const subscriptions = await ctx.runQuery(
        components.stripe.public.listSubscriptionsByUserId,
        { userId: userInfo._id }
      );

      const cancelingSubscription = subscriptions.find(
        (sub) =>
          (sub.status === "active" || sub.status === "trialing") &&
          sub.cancelAtPeriodEnd
      );

      if (!cancelingSubscription) {
        throw new ConvexError({
          code: BILLING_ERROR_CODE.SUBSCRIPTION_CANCEL_FAILED,
          message: "No subscription found that is set to cancel",
        });
      }

      await callStripe("reactivateSubscription", () =>
        stripe.reactivateSubscription(ctx, {
          stripeSubscriptionId: cancelingSubscription.stripeSubscriptionId,
        })
      );

      return null;
    }),
  returns: v.null(),
});

/**
 * Sync subscription status from Stripe API.
 * Called when user returns from checkout and webhook hasn't arrived yet.
 * Saves what Stripe returns, so the app does not depend on the webhook.
 *
 * @see https://raw.githubusercontent.com/t3dotgg/stripe-recommendations/refs/heads/main/README.md
 */
export const syncSubscriptionFromStripe = action({
  args: {},
  handler: async (ctx) => {
    const authId = await requireAuthId(ctx);
    await limitBilling(ctx, authId);

    const userInfo = await ctx.runQuery(
      internal.billing.queries.requireCurrentUserForBilling
    );

    const customerId = userInfo.stripeCustomerId;

    if (!customerId) {
      // No Stripe customer exists - user has never subscribed
      return { hasActiveSubscription: false, success: true };
    }

    // A failed save is reported like a failed read: the caller shows the
    // plan it already has and the webhook catches up
    try {
      const readStartedAt = Date.now();
      const subscriptions = await listStripeSubscriptions(customerId);
      await saveSubscriptions(ctx, subscriptions, readStartedAt);
      return {
        hasActiveSubscription: subscriptions.some((subscription) =>
          PRO_SUBSCRIPTION_STATUSES.includes(subscription.status)
        ),
        success: true,
      };
    } catch (error) {
      log.error(
        "[syncSubscriptionFromStripe] Failed to sync subscriptions:",
        error
      );
      return { hasActiveSubscription: false, success: false };
    }
  },
  returns: v.object({
    hasActiveSubscription: v.boolean(),
    success: v.boolean(),
  }),
});

// A failed cleanup retries after 1, 2, 4 … 64 minutes, about two hours in all,
// then gives up
const DELETED_USER_BILLING_MAX_ATTEMPTS = 8;

interface CleanupFailureReport {
  readonly attempts: number;
  readonly authId: string;
  readonly lastErrorSummary: string;
  readonly stripeCustomerId: string;
}

/**
 * Record a customer whose billing cleanup stopped, email the owner, then note
 * on the record that the alert was queued. A failed step is logged and the
 * next still runs, so the owner hears even without a record. It never
 * rejects, so it cannot fail the action or hide the caller's own error.
 */
const reportBillingCleanupFailure = async (
  ctx: ActionCtx,
  report: CleanupFailureReport
) => {
  const recorded = await tryCatchRaw(() =>
    ctx.runMutation(
      internal.billing.mutations.recordBillingCleanupFailure,
      report
    )
  );
  if (!recorded.ok) {
    log.error(
      "[cancelDeletedUserBilling] Failed to record the billing cleanup failure; alerting without a record:",
      report.stripeCustomerId,
      recorded.error
    );
  }
  const logger = recorded.ok
    ? log.with({ failureId: recorded.data.failureId })
    : log;

  const sent = await tryCatchRaw(() =>
    sendBillingCleanupAlert(
      ctx,
      recorded.ok ? recorded.data : { ...report, failedAt: Date.now() }
    )
  );
  if (!sent.ok) {
    logger.error(
      recorded.ok
        ? "[cancelDeletedUserBilling] Failed to send the billing cleanup alert; the failure is recorded:"
        : "[cancelDeletedUserBilling] Failed to send the billing cleanup alert, and the failure is not recorded:",
      report.stripeCustomerId,
      sent.error
    );
    return;
  }
  if (!(sent.data && recorded.ok)) {
    return;
  }

  const stamped = await tryCatchRaw(() =>
    ctx.runMutation(internal.billing.mutations.markBillingCleanupAlertSent, {
      failureId: recorded.data.failureId,
    })
  );
  if (!stamped.ok) {
    logger.error(
      "[cancelDeletedUserBilling] The billing cleanup alert was queued, but its alertSentAt was not recorded:",
      report.stripeCustomerId,
      stamped.error
    );
  }
};

/**
 * End the billing of a user deleted outside the app, such as in the WorkOS
 * dashboard. The user record, and with it the in-app billing portal, is
 * already gone, so a failed attempt schedules the next one, and the last
 * records the failure and alerts the owner.
 */
export const cancelDeletedUserBilling = internalAction({
  args: {
    attempt: v.number(),
    authId: v.string(),
    stripeCustomerId: v.string(),
  },
  handler: async (ctx, args) => {
    const attempts = args.attempt + 1;
    const outcome = await tryCatchRaw(() =>
      endStripeBilling(args.stripeCustomerId)
    );
    if (outcome.ok) {
      return null;
    }
    if (!(outcome.error instanceof ExternalServiceError)) {
      // A bug ends the retries, since a retry would not fix it, so the owner
      // is told now and the original error still fails the function
      log.error(
        "[cancelDeletedUserBilling] Stopped on an unexpected error; cancel the customer's subscriptions in Stripe:",
        args.stripeCustomerId,
        outcome.error
      );
      await reportBillingCleanupFailure(ctx, {
        attempts,
        authId: args.authId,
        lastErrorSummary: billingFailureSummary(outcome.error),
        stripeCustomerId: args.stripeCustomerId,
      });
      throw outcome.error;
    }
    const failure = outcome.error;
    log.error(
      "[cancelDeletedUserBilling] Failed to cancel subscriptions:",
      failure
    );

    if (attempts < DELETED_USER_BILLING_MAX_ATTEMPTS) {
      await ctx.scheduler.runAfter(
        2 ** args.attempt * 60_000,
        internal.billing.actions.cancelDeletedUserBilling,
        {
          attempt: attempts,
          authId: args.authId,
          stripeCustomerId: args.stripeCustomerId,
        }
      );
      return null;
    }

    log.error(
      "[cancelDeletedUserBilling] Gave up; cancel the customer's subscriptions in Stripe:",
      args.stripeCustomerId
    );
    await reportBillingCleanupFailure(ctx, {
      attempts,
      authId: args.authId,
      lastErrorSummary: billingFailureSummary(failure),
      stripeCustomerId: args.stripeCustomerId,
    });
    return null;
  },
  returns: v.null(),
});
