"use node";

import { render } from "@react-email/render";
import BillingCleanupFailureEmail from "@repo/email/emails/billing-cleanup-failure-email";
import WelcomeToProEmail from "@repo/email/emails/welcome-to-pro-email";
import { v } from "convex/values";

import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { internalAction } from "../_generated/server";
import { fromAddress, resend } from "../emails/index";
import { readEnv } from "../env";
import { log } from "../log";
import { stripeCustomerDashboardUrl } from "./stripe";

/**
 * A billing cleanup failure, as recordBillingCleanupFailure returns it. When
 * recording it failed, it has no failureId and its subscriptions are unknown.
 */
interface BillingCleanupFailure {
  readonly attempts: number;
  readonly authId: string;
  readonly failedAt: number;
  readonly failureId?: string;
  readonly lastErrorSummary: string;
  readonly stripeCustomerId: string;
  readonly subscriptionIds?: readonly string[];
}

/**
 * Tell the owner at BILLING_ALERT_EMAIL that a deleted user's Stripe billing
 * must be cancelled by hand. Returns false, with a warning, when the variable
 * is unset; a failed render or send rejects.
 */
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
    return false;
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
  await resend.sendEmail(ctx, {
    from: fromAddress(),
    headers: [{ name: "X-Email-Category", value: "billing_cleanup_failure" }],
    html,
    subject: `Action needed: cancel Stripe billing for customer ${failure.stripeCustomerId} of a deleted user`,
    text,
    to,
  });
  return true;
};

/**
 * Send the welcome to Pro email (triggered when a subscription grants Pro)
 */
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
