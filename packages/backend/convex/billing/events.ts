import type { StripeEventHandlers } from "@convex-dev/stripe";
import type { GenericActionCtx, GenericDataModel } from "convex/server";
import type Stripe from "stripe";

import { internal } from "../_generated/api";
import { log } from "../log";
import { STRIPE_PRICE_LOOKUP_KEY } from "./constants";
import { subscriptionPhase } from "./subscription";

type ActionCtx = GenericActionCtx<GenericDataModel>;

const welcomeProSubscription = async (
  ctx: ActionCtx,
  subscription: Stripe.Subscription
) => {
  const { priceLookupKey, userId } = subscription.metadata;
  const proPlan =
    priceLookupKey === STRIPE_PRICE_LOOKUP_KEY.PRO_MONTHLY ||
    priceLookupKey === STRIPE_PRICE_LOOKUP_KEY.PRO_YEARLY;

  if (!proPlan || subscriptionPhase(subscription.status) !== "access") {
    return;
  }

  // The mutation skips an id that names no user
  await ctx.runMutation(internal.billing.mutations.sendProWelcomeEmailOnce, {
    stripeSubscriptionId: subscription.id,
    userId: userId ?? "",
  });
};

export const stripeEventHandlers: StripeEventHandlers = {
  "customer.subscription.created": (ctx, event) =>
    welcomeProSubscription(ctx, event.data.object),

  "customer.subscription.deleted": (_ctx, event) => {
    log
      .with({ stripeEventId: event.id })
      .info("Subscription cancelled:", event.data.object.id);
    return Promise.resolve();
  },

  "customer.subscription.updated": async (ctx, event) => {
    const { object: subscription, previous_attributes: previous } = event.data;

    if (
      previous?.status !== undefined &&
      subscriptionPhase(previous.status) !== "access"
    ) {
      await welcomeProSubscription(ctx, subscription);
    }

    if (subscription.cancel_at_period_end) {
      const cancellationDate =
        subscription.cancel_at === null
          ? "the end of the current billing period"
          : new Date(subscription.cancel_at * 1000).toISOString();
      log
        .with({ stripeEventId: event.id })
        .info(
          "Subscription set to cancel:",
          subscription.id,
          "at",
          cancellationDate
        );
    }
  },
};

export const onStripeEvent = (
  _ctx: ActionCtx,
  event: Stripe.Event
): Promise<void> => {
  log
    .with({ stripeEventId: event.id })
    .info("Stripe event received:", event.type);
  return Promise.resolve();
};
