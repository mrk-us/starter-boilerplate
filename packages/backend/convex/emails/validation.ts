import { v } from "convex/values";

export const category = v.union(
  v.literal("email_verification"),
  v.literal("password_reset"),
  v.literal("account_exists"),
  v.literal("welcome"),
  v.literal("welcome_to_pro"),
  v.literal("billing_cleanup_failure")
);
