import { v } from "convex/values";

import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { internalQuery, query } from "../_generated/server";
import { getAuthenticatedUser, requireAuthId } from "../auth/helpers";
import type { UserSubscription } from "../billing/types";

export const userExistsByAuthId = query({
  args: {},
  handler: async (ctx) => {
    const authId = await requireAuthId(ctx);
    const user = await ctx.db
      .query("users")
      .withIndex("authId", (q) => q.eq("authId", authId))
      .first();
    return user !== null;
  },
  returns: v.boolean(),
});

export const getUserById = internalQuery({
  args: {
    userId: v.id("users"),
  },
  handler: async (ctx, args) => await ctx.db.get(args.userId),
});

// Email is not unique until a user.updated webhook moves the previous owner.
export const getUserByEmail = internalQuery({
  args: {
    email: v.union(v.string(), v.array(v.string()), v.null()),
  },
  handler: async (ctx, args) => {
    if (!args.email) {
      return null;
    }

    const emailToSearch = Array.isArray(args.email)
      ? args.email[0]
      : args.email;

    if (!emailToSearch || typeof emailToSearch !== "string") {
      return null;
    }

    const users = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", emailToSearch))
      .take(2);

    return users.length === 1 ? users[0] : null;
  },
});

export const getUserByAuthId = internalQuery({
  args: {
    authId: v.string(),
  },
  handler: async (ctx, args) => {
    if (!args.authId) {
      return null;
    }

    return await ctx.db
      .query("users")
      .withIndex("authId", (q) => q.eq("authId", args.authId))
      .unique();
  },
});

export const getCurrentUser = query({
  args: {},
  handler: async (
    ctx,
    _args
  ): Promise<(Doc<"users"> & { subscription: UserSubscription }) | null> => {
    const user = await getAuthenticatedUser(ctx);

    if (!user) {
      return null;
    }

    // Get subscription status via runtime query (decoupled from billing module)
    const subscription = await ctx.runQuery(
      internal.billing.queries.getSubscriptionStatusByUserId,
      { userId: user._id }
    );

    return {
      ...user,
      subscription,
    };
  },
});
