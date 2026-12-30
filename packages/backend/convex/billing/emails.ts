"use node";

import { render } from "@react-email/render";
import BillingCleanupFailureEmail from "@repo/email/emails/billing-cleanup-failure-email";
import WelcomeToProEmail from "@repo/email/emails/welcome-to-pro-email";
import { v } from "convex/values";

import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalAction } from "../_generated/server";
import type { ActionCtx } from "../_generated/server";
import { readEnv } from "../env";
import { log } from "../log";
import { stripeCustomerDashboardUrl } from "./stripe";

interface BillingCleanupFailure {
  readonly attempts: number;
  readonly authId: string;
  readonly failedAt: number;
  readonly failureId?: Id<"billingCleanupFailures">;
  readonly lastErrorSummary: string;
  readonly stripeCustomerId: string;
  readonly subscriptionIds?: readonly string[];
}

export const sendBillingCleanupAlert = async (
  ctx: ActionCtx,
  failure: BillingCleanupFailure
) => {
  const to = readEnv("BILLING_ALERT_EMAIL");
  if (to === undefined) {
    log.warn(
      "BILLING_ALERT_EMAIL is not set, so no alert was sent; cancel the customer's subscriptions in Stripe:",
      failure.stripeCustomerId
    );
    return;
  }

  const template = BillingCleanupFailureEmail({
    ...failure,
    failedAt: new Date(failure.failedAt).toISOString(),
    stripeCustomerUrl: stripeCustomerDashboardUrl(failure.stripeCustomerId),
  });
  const [html, text] = await Promise.all([
    render(template),
    render(template, { plainText: true }),
  ]);
  await ctx.runMutation(internal.billing.mutations.queueBillingCleanupAlert, {
    failedAt: failure.failedAt,
    failureId: failure.failureId,
    html,
    subject: `Action needed: cancel Stripe billing for customer ${failure.stripeCustomerId} of a deleted user`,
    text,
    to,
  });
};

export const sendWelcomeToProEmail = internalAction({
  args: {
    name: v.string(),
    stripeSubscriptionId: v.string(),
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const html = await render(WelcomeToProEmail({ name: args.name }));
    await ctx.runMutation(internal.billing.mutations.queueProWelcomeEmail, {
      html,
      stripeSubscriptionId: args.stripeSubscriptionId,
      userId: args.userId,
    });
  },
});
