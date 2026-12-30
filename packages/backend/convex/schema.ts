import { vEmailId } from "convex-cloudflare-email";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

import { category } from "./emails/validation";

export default defineSchema({
  emailHistory: defineTable({
    category,
    emailId: vEmailId,
    recipient: v.string(),
  }).index("recipient", ["recipient"]),
  users: defineTable({
    authId: v.string(),
    // While set and in the future, one action owns this user's checkout or
    // account deletion, so two of them cannot each leave a payable session
    billingLockExpiresAt: v.optional(v.number()),
    email: v.string(),
    name: v.string(),
    // WorkOS updatedAt of the user that set the name, so an older save that
    // finishes later cannot overwrite a newer one
    nameUpdatedAt: v.optional(v.string()),
    // OAuth profile picture URL (from WorkOS/social login)
    profilePictureUrl: v.optional(v.string()),
    // WorkOS updatedAt of the user that set the email and picture, so an
    // older webhook cannot overwrite a newer sign-in sync
    profileUpdatedAt: v.optional(v.string()),
    setupComplete: v.optional(v.boolean()),
    // Cached Stripe customer ID
    stripeCustomerId: v.optional(v.string()),
  })
    .index("authId", ["authId"])
    .index("email", ["email"]),
  // Subscriptions that received the welcome to Pro email
  proWelcomes: defineTable({
    stripeSubscriptionId: v.string(),
  }).index("stripeSubscriptionId", ["stripeSubscriptionId"]),
  // WorkOS IDs of accounts that sign-up created without a password. Setting
  // the first password removes the row, and a call that finds no row cannot
  // set one, so only the password reset flow can replace a password.
  pendingPasswords: defineTable(
    v.union(
      v.object({
        authId: v.string(),
        // When the daily cleanup may delete the account: 7 days after sign-up
        // or its latest code
        cleanupAt: v.number(),
        state: v.literal("unverified"),
      }),
      // The email is verified or the owner got in, so it is never deleted
      v.object({ authId: v.string(), state: v.literal("confirmed") })
    )
  )
    .index("authId", ["authId"])
    .index("by_state_and_cleanupAt", ["state", "cleanupAt"]),
  // WorkOS IDs of deleted users. A profile sync that read the WorkOS user
  // before the deletion must not create the record again afterwards.
  deletedUsers: defineTable({
    authId: v.string(),
  }).index("authId", ["authId"]),
  // Customers of deleted users whose Stripe billing cancelDeletedUserBilling
  // gave up on or stopped on a bug. The owner cancels it in Stripe, then sets
  // resolvedAt. A customer has at most one unresolved row; a later one updates it.
  billingCleanupFailures: defineTable({
    // When Cloudflare accepted the latest alert for BILLING_ALERT_EMAIL
    alertSentAt: v.optional(v.number()),
    attempts: v.number(),
    authId: v.string(),
    failedAt: v.number(),
    // The failed Stripe operation, reason and safe SDK fields, or only the
    // class of an unexpected error; never secrets or error messages
    lastErrorSummary: v.string(),
    resolvedAt: v.optional(v.number()),
    stripeCustomerId: v.string(),
    // Subscriptions the Stripe component stores that can still charge
    subscriptionIds: v.array(v.string()),
  })
    .index("by_stripeCustomerId_and_resolvedAt", [
      "stripeCustomerId",
      "resolvedAt",
    ])
    .index("by_resolvedAt_and_failedAt", ["resolvedAt", "failedAt"]),
});
