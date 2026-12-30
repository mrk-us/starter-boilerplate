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
  })
    .index("authId", ["authId"])
    .index("email", ["email"]),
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
});
