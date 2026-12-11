"use node";

import { render } from "@react-email/render";
import { APP_NAME } from "@repo/config";
import AccountExistsEmail from "@repo/email/emails/account-exists-email";
import PasswordResetEmail from "@repo/email/emails/password-reset-email";
import VerifyEmailEmail from "@repo/email/emails/verify-email";
import WelcomeEmail from "@repo/email/emails/welcome-email";
import { v } from "convex/values";

import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { internalAction } from "../_generated/server";
import { createEmailLinkToken } from "../auth/proofs";
import { loggableWorkosFailure, workosApi } from "../auth/workos";
import { appUrl } from "../env";
import { log } from "../log";
import { rateLimiter } from "../ratelimiter";
import { catchServiceError } from "../services";
import { fromAddress, resend } from "./index";

// Webhook events omit the code and the token, so a failed lookup would lose the
// email. These are the waits before each new lookup.
const LOOKUP_RETRY_DELAYS_MS = [5000, 30_000, 120_000];

/**
 * Render an email and queue it with the Resend component, which owns delivery
 * and retries. A failed send fails the job, so it shows as failed instead of
 * as a sent email.
 */
const sendEmail = async (
  ctx: ActionCtx,
  email: {
    headers: { name: string; value: string }[];
    subject: string;
    to: string;
  },
  template: Parameters<typeof render>[0]
) => {
  const html = await render(template);
  await resend.sendEmail(ctx, { ...email, from: fromAddress(), html });
};

/**
 * Send email verification email (triggered by webhook)
 */
export const sendEmailVerificationEmail = internalAction({
  args: {
    attempt: v.optional(v.number()),
    emailVerificationId: v.string(),
  },
  handler: async (ctx, args) => {
    if (!args.emailVerificationId) {
      log.warn("Invalid emailVerificationId:", args.emailVerificationId);
      return;
    }

    // A failed lookup is scheduled again, so it outlives this action
    const emailVerification = await catchServiceError(
      workosApi.getEmailVerification(args.emailVerificationId),
      async (failure) => {
        const attempt = args.attempt ?? 0;
        const retryDelay = LOOKUP_RETRY_DELAYS_MS[attempt];

        if (retryDelay === undefined) {
          log.error(
            "Failed to get email verification:",
            loggableWorkosFailure(failure)
          );
        } else {
          await ctx.scheduler.runAfter(
            retryDelay,
            internal.emails.actions.sendEmailVerificationEmail,
            {
              attempt: attempt + 1,
              emailVerificationId: args.emailVerificationId,
            }
          );
        }
        return null;
      }
    );

    if (!emailVerification) {
      return;
    }

    // Rate limit per recipient, because each event has a new id
    const { ok } = await rateLimiter.limit(ctx, "verificationEmail", {
      key: emailVerification.email,
    });

    if (!ok) {
      log.warn(
        "No verification email was sent, as the recipient reached its limit of 10 an hour (verificationEmail):",
        args.emailVerificationId
      );
      return;
    }

    // The token gives the code page a rate limit that only this mailbox can
    // spend. The page also works without it, for an email the person types.
    const linkToken = await createEmailLinkToken(
      emailVerification.email.toLowerCase().trim()
    );
    const verificationUrl = `${appUrl()}/verify-email?email=${encodeURIComponent(emailVerification.email)}&token=${linkToken}`;

    await sendEmail(
      ctx,
      {
        headers: [{ name: "X-Email-Category", value: "email_verification" }],
        subject: "Verify your email",
        to: emailVerification.email,
      },
      VerifyEmailEmail({
        code: emailVerification.code,
        url: verificationUrl,
      })
    );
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
  handler: async (ctx, args) => {
    if (!args.passwordResetId) {
      log.warn("Invalid passwordResetId:", args.passwordResetId);
      return;
    }

    // A failed lookup is scheduled again, so it outlives this action
    const passwordReset = await catchServiceError(
      workosApi.getPasswordReset(args.passwordResetId),
      async (failure) => {
        const attempt = args.attempt ?? 0;
        const retryDelay = LOOKUP_RETRY_DELAYS_MS[attempt];

        if (retryDelay === undefined) {
          log.error(
            "Failed to get password reset:",
            loggableWorkosFailure(failure)
          );
        } else {
          await ctx.scheduler.runAfter(
            retryDelay,
            internal.emails.actions.sendPasswordResetEmail,
            {
              attempt: attempt + 1,
              passwordResetId: args.passwordResetId,
            }
          );
        }
        return null;
      }
    );

    if (!passwordReset) {
      return;
    }

    // Rate limit per recipient, because each event has a new id
    const { ok } = await rateLimiter.limit(ctx, "passwordResetEmail", {
      key: passwordReset.email,
    });

    if (!ok) {
      log.warn("Rate limited: sendPasswordResetEmail", args.passwordResetId);
      return;
    }

    const resetUrl = `${appUrl()}/reset-password?token=${passwordReset.passwordResetToken}`;

    await sendEmail(
      ctx,
      {
        headers: [{ name: "X-Email-Category", value: "password_reset" }],
        subject: "Reset your password",
        to: passwordReset.email,
      },
      PasswordResetEmail({ url: resetUrl })
    );
  },
});

/**
 * Tell the owner of an email that someone tried to sign up with it. Sign-up
 * shows the same page whether or not the email had an account, so this email
 * is how the owner learns to sign in instead.
 */
export const sendAccountExistsEmail = internalAction({
  args: {
    email: v.string(),
  },
  handler: async (ctx, args) => {
    const { ok } = await rateLimiter.limit(ctx, "signUpExistingAccountEmail", {
      key: args.email,
    });

    if (!ok) {
      log.warn("Rate limited: sendAccountExistsEmail");
      return;
    }

    await sendEmail(
      ctx,
      {
        headers: [{ name: "X-Email-Category", value: "account_exists" }],
        subject: `You already have a ${APP_NAME} account`,
        to: args.email,
      },
      AccountExistsEmail({
        resetUrl: `${appUrl()}/forgot-password`,
        signInUrl: `${appUrl()}/sign-in`,
      })
    );
  },
});

/**
 * Send the welcome email. The user's current address is read when the email
 * is queued, so an address change or deletion since scheduling is respected.
 */
export const sendWelcomeEmail = internalAction({
  args: {
    name: v.string(),
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const html = await render(WelcomeEmail({ name: args.name }));
    await ctx.runMutation(internal.users.mutations.queueWelcomeEmail, {
      html,
      userId: args.userId,
    });
  },
});
