import { Resend } from "@convex-dev/resend";
import { APP_NAME } from "@repo/config";

import { components, internal } from "../_generated/api";
import { httpAction } from "../_generated/server";
import { requireEnv } from "../env";

/**
 * The Resend component, which reports email events to
 * `handleResendEventWebhook`. It needs RESEND_API_KEY and RESEND_WEBHOOK_SECRET;
 * `fromAddress` needs RESEND_FROM_EMAIL.
 */
export const resend: Resend = new Resend(components.resend, {
  onEmailEvent: internal.emails.events.handleResendEventWebhook,
  testMode: false,
});

// A quoted display name stays valid when APP_NAME contains a comma
const DISPLAY_NAME = APP_NAME.replaceAll(/["\\]/gu, "\\$&");

/**
 * The sender of every email: the app's name and RESEND_FROM_EMAIL, read on
 * each call. Throws when RESEND_FROM_EMAIL is not set, so nothing is queued
 * without a sender.
 */
export const fromAddress = () =>
  `"${DISPLAY_NAME}" <${requireEnv("RESEND_FROM_EMAIL")}>`;

/**
 * Resend webhook endpoint. A bad signature is the sender's error, so it returns
 * 400. Other failures still return 500, so Resend retries the delivery.
 */
export const handleResendWebhook = httpAction(async (ctx, req) => {
  try {
    return await resend.handleResendEventWebhook(ctx, req);
  } catch (error) {
    if (error instanceof Error && error.name === "WebhookVerificationError") {
      return new Response("Invalid webhook signature", { status: 400 });
    }
    throw error;
  }
});
