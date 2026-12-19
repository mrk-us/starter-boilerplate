import { Resend } from "@convex-dev/resend";
import { APP_NAME } from "@repo/config";

import { components, internal } from "../_generated/api";
import { httpAction } from "../_generated/server";
import { requireEnv } from "../env";

export const resend: Resend = new Resend(components.resend, {
  onEmailEvent: internal.emails.events.handleResendEventWebhook,
  testMode: false,
});

// A quoted display name stays valid when APP_NAME contains a comma
const DISPLAY_NAME = APP_NAME.replaceAll(/["\\]/gu, "\\$&");

export const fromAddress = () =>
  `"${DISPLAY_NAME}" <${requireEnv("RESEND_FROM_EMAIL")}>`;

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
