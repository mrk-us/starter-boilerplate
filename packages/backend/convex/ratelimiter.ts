import { DAY, HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import type { RateLimitReturns } from "@convex-dev/rate-limiter";
import { ConvexError } from "convex/values";

import { components } from "./_generated/api";
import { ERROR_CODE } from "./errors/constants";

// These rates suit development and are meant to be lowered for production.
export const rateLimiter = new RateLimiter(components.rateLimiter, {
  /*
   * Account deletion: 5 attempts per day per user
   */
  deleteUser: {
    capacity: 5,
    kind: "token bucket",
    period: DAY,
    rate: 5,
  },

  /*
   * Password reset email: 10 per hour per recipient. Anyone can request a
   * reset for an address, so resets cannot use up verification email.
   */
  passwordResetEmail: {
    capacity: 10,
    kind: "token bucket",
    period: HOUR,
    rate: 10,
  },

  /*
   * Password reset ceiling: 20 attempts per hour per email, across all clients.
   * passwordResetEmail limits the email that this can send.
   */
  passwordReset: {
    capacity: 20,
    kind: "token bucket",
    period: HOUR,
    rate: 20,
  },

  /*
   * Password reset: 5 attempts per hour per client
   */
  passwordResetByClient: {
    capacity: 5,
    kind: "token bucket",
    period: HOUR,
    rate: 5,
  },

  /*
   * New password from a reset link: 10 attempts per hour per client
   */
  resetPasswordByClient: {
    capacity: 10,
    kind: "token bucket",
    period: HOUR,
    rate: 10,
  },

  /*
   * Verification email: 10 per hour per recipient
   */
  verificationEmail: {
    capacity: 10,
    kind: "token bucket",
    period: HOUR,
    rate: 10,
  },

  /*
   * Email verification rate limit: 1 attempt per minute per id
   */
  resendEmailVerification: {
    capacity: 1,
    kind: "token bucket",
    period: MINUTE,
    rate: 1,
  },

  /*
   * Email verification rate limit: 5 attempts per hour per id
   */
  resendEmailVerificationMaxAttempts: {
    capacity: 5,
    kind: "token bucket",
    period: HOUR,
    rate: 5,
  },

  /*
   * Profile writes that reach WorkOS: 20 per hour per user
   */
  profileUpdate: {
    capacity: 10,
    kind: "token bucket",
    period: HOUR,
    rate: 20,
  },

  /*
   * First password after sign-up: 10 attempts per hour per client
   */
  setPasswordByClient: {
    capacity: 10,
    kind: "token bucket",
    period: HOUR,
    rate: 10,
  },

  /*
   * Sign in lockout: 100 failed passwords per 30 minutes per email. This is above
   * the per-client limit, so one client cannot lock an account.
   */
  signIn: {
    capacity: 100,
    kind: "token bucket",
    period: HOUR / 2,
    rate: 100,
  },

  /*
   * Sign in: 60 attempts per 30 minutes per client
   */
  signInByClient: {
    capacity: 60,
    kind: "token bucket",
    period: HOUR / 2,
    rate: 60,
  },

  /*
   * Sign up ceiling: 50 attempts per hour per email, across all clients
   */
  signUp: {
    capacity: 50,
    kind: "token bucket",
    period: HOUR,
    rate: 50,
  },

  /*
   * New code asked for with a valid token from the emailed link: 5 per hour
   * per email. Only the mailbox has the token, so callers who spend signUp
   * cannot stop its owner's resend. Each code still meets the per-account and
   * per-recipient email limits, so this sends no more email.
   */
  signUpWithLink: {
    capacity: 5,
    kind: "token bucket",
    period: HOUR,
    rate: 5,
  },

  /*
   * Sign up: 10 attempts per hour per client
   */
  signUpByClient: {
    capacity: 10,
    kind: "token bucket",
    period: HOUR,
    rate: 10,
  },

  /*
   * Account-exists email: 3 per hour per recipient. Anyone can sign up with an
   * address, so this caps how often its owner hears about it.
   */
  signUpExistingAccountEmail: {
    capacity: 3,
    kind: "token bucket",
    period: HOUR,
    rate: 3,
  },

  /*
   * Email verification code ceiling: 10 attempts per hour per email, across
   * all clients, for callers without the emailed link's token. Anyone can
   * spend it, so the link has its own limit; this one keeps guessing a
   * 6-digit code hopeless.
   */
  verifyEmail: {
    capacity: 10,
    kind: "token bucket",
    period: HOUR,
    rate: 10,
  },

  /*
   * Email verification code with a valid token from the emailed link: 10
   * attempts per hour per email. Only the mailbox has the token, so callers
   * who spend verifyEmail cannot lock its owner out, and a forwarded link
   * adds at most 10 guesses an hour.
   */
  verifyEmailWithLink: {
    capacity: 10,
    kind: "token bucket",
    period: HOUR,
    rate: 10,
  },

  /*
   * Email verification code: 10 attempts per hour per client
   */
  verifyEmailByClient: {
    capacity: 10,
    kind: "token bucket",
    period: HOUR,
    rate: 10,
  },
});

/** Throw with when to try again, unless a limit allowed the attempt. */
export const assertWithinRateLimit = ({ ok, retryAfter }: RateLimitReturns) => {
  if (!ok) {
    throw new ConvexError({
      code: ERROR_CODE.RATE_LIMITED,
      message: `Too many attempts. Please try again in ${Math.ceil(retryAfter / 60_000)} minutes.`,
    });
  }
};
