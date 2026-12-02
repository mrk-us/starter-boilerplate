"use node";

import { render } from "@react-email/render";
import { APP_NAME, APP_URL } from "@repo/config";
import PasswordResetEmail from "@repo/email/emails/password-reset-email";
import VerifyEmailEmail from "@repo/email/emails/verify-email";
import WelcomeEmail from "@repo/email/emails/welcome-email";
import WelcomeToProEmail from "@repo/email/emails/welcome-to-pro-email";
import { tryCatch } from "@repo/shared";
import { v } from "convex/values";

import { internal } from "../_generated/api";
import { internalAction } from "../_generated/server";
import { authKit } from "../auth";
import { createVerifyToken } from "../auth/proofs";
import { rateLimiter } from "../ratelimiter";
import { resend } from "./index";

// Webhook events omit the code and the token, so a failed lookup would lose the
// email. These are the waits before each new lookup.
const LOOKUP_RETRY_DELAYS_MS = [5000, 30_000, 120_000];

// A quoted display name stays valid when APP_NAME contains a comma
const getFromAddress = () => {
  const displayName = APP_NAME.replaceAll(/["\\]/gu, "\\$&");
  return `"${displayName}" <${process.env.RESEND_FROM_EMAIL}>`;
};

/**
 * Send email verification email (triggered by webhook)
 */
export const sendEmailVerificationEmail = internalAction({
  args: {
    attempt: v.optional(v.number()),
    emailVerificationId: v.string(),
  },
  handler: async (ctx, args): Promise<void> => {
    // Validate input
    if (!args.emailVerificationId) {
      console.warn("Invalid emailVerificationId:", args.emailVerificationId);
      return;
    }

    // Fetch email verification from WorkOS
    const { data: emailVerificationData, error: emailVerificationError } =
      await tryCatch(
        authKit.workos.userManagement.getEmailVerification(
          args.emailVerificationId
        )
      );

    if (emailVerificationError) {
      const attempt = args.attempt ?? 0;
      const retryDelay = LOOKUP_RETRY_DELAYS_MS[attempt];

      if (retryDelay === undefined) {
        console.error(
          "Failed to get email verification:",
          emailVerificationError.message
        );
        return;
      }

      await ctx.scheduler.runAfter(
        retryDelay,
        internal.emails.actions.sendEmailVerificationEmail,
        { attempt: attempt + 1, emailVerificationId: args.emailVerificationId }
      );
      return;
    }

    if (!emailVerificationData) {
      console.warn("Email verification not found:", args.emailVerificationId);
      return;
    }

    // Rate limit per recipient, because each event has a new id
    const { ok } = await rateLimiter.limit(ctx, "authEmailPerRecipient", {
      key: emailVerificationData.email,
    });

    if (!ok) {
      console.warn(
        "Rate limited: sendEmailVerificationEmail",
        args.emailVerificationId
      );
      return;
    }

    // Build verification URL
    const verifyToken = await createVerifyToken(emailVerificationData.userId);
    const verificationUrl = `${APP_URL}/verify-email?authId=${emailVerificationData.userId}&token=${verifyToken}`;

    // Send email
    const { error: sendEmailError } = await tryCatch(
      resend.sendEmail(ctx, {
        from: getFromAddress(),
        headers: [{ name: "X-Email-Category", value: "email_verification" }],
        html: await render(
          VerifyEmailEmail({
            code: emailVerificationData.code,
            url: verificationUrl,
          })
        ),
        subject: "Verify your email",
        to: emailVerificationData.email,
      })
    );

    if (sendEmailError) {
      console.error(
        "Failed to send verification email:",
        sendEmailError.message
      );
    }
  },
});

/**
 * Send password reset email (triggered by webhook)
 */
export const sendPasswordResetEmail = internalAction({
  args: {
    attempt: v.optional(v.number()),
    passwordResetId: v.string(),
  },
  handler: async (ctx, args): Promise<void> => {
    if (!args.passwordResetId) {
      // Validate input
      console.warn("Invalid passwordResetId:", args.passwordResetId);
      return;
    }

    // Fetch password reset from WorkOS
    const { data: passwordResetData, error: passwordResetError } =
      await tryCatch(
        authKit.workos.userManagement.getPasswordReset(args.passwordResetId)
      );

    if (passwordResetError) {
      const attempt = args.attempt ?? 0;
      const retryDelay = LOOKUP_RETRY_DELAYS_MS[attempt];

      if (retryDelay === undefined) {
        console.error(
          "Failed to get password reset:",
          passwordResetError.message
        );
        return;
      }

      await ctx.scheduler.runAfter(
        retryDelay,
        internal.emails.actions.sendPasswordResetEmail,
        { attempt: attempt + 1, passwordResetId: args.passwordResetId }
      );
      return;
    }

    if (!passwordResetData) {
      console.warn("Password reset not found:", args.passwordResetId);
      return;
    }

    // Rate limit per recipient, because each event has a new id
    const { ok } = await rateLimiter.limit(ctx, "authEmailPerRecipient", {
      key: passwordResetData.email,
    });

    if (!ok) {
      console.warn(
        "Rate limited: sendPasswordResetEmail",
        args.passwordResetId
      );
      return;
    }

    // Build reset URL
    const resetUrl = `${APP_URL}/reset-password?token=${passwordResetData.passwordResetToken}`;

    // Send email
    const { error: sendEmailError } = await tryCatch(
      resend.sendEmail(ctx, {
        from: getFromAddress(),
        headers: [{ name: "X-Email-Category", value: "password_reset" }],
        html: await render(PasswordResetEmail({ url: resetUrl })),
        subject: "Reset your password",
        to: passwordResetData.email,
      })
    );

    if (sendEmailError) {
      console.error(
        "Failed to send password reset email:",
        sendEmailError.message
      );
    }
  },
});

/**
 * Send welcome email (internal action)
 */
export const sendWelcomeEmail = internalAction({
  args: {
    email: v.string(),
    name: v.string(),
  },
  handler: async (ctx, args) => {
    // Validate input
    if (!(args.email && args.name)) {
      console.warn("Invalid welcome email params:", {
        email: args.email,
        name: args.name,
      });
      return;
    }

    // Send email
    const { error: sendEmailError } = await tryCatch(
      resend.sendEmail(ctx, {
        from: getFromAddress(),
        html: await render(WelcomeEmail({ name: args.name })),
        subject: `Welcome to ${APP_NAME}`,
        to: args.email,
      })
    );

    if (sendEmailError) {
      console.error("Failed to send welcome email:", sendEmailError.message);
    }
  },
});

/**
 * Send welcome to Pro email (triggered when user subscribes to Pro plan)
 */
export const sendWelcomeToProEmail = internalAction({
  args: {
    email: v.string(),
    name: v.string(),
  },
  handler: async (ctx, args) => {
    // Validate input
    if (!(args.email && args.name)) {
      console.warn("Invalid welcome to pro email params:", {
        email: args.email,
        name: args.name,
      });
      return;
    }

    // Send email
    const { error: sendEmailError } = await tryCatch(
      resend.sendEmail(ctx, {
        from: getFromAddress(),
        headers: [{ name: "X-Email-Category", value: "welcome_to_pro" }],
        html: await render(
          WelcomeToProEmail({
            name: args.name,
          })
        ),
        subject: `Welcome to ${APP_NAME} Pro!`,
        to: args.email,
      })
    );

    if (sendEmailError) {
      console.error(
        "Failed to send welcome to pro email:",
        sendEmailError.message
      );
    }
  },
});
