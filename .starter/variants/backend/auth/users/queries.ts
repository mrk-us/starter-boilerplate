import { v } from "convex/values";

import { internalQuery, query } from "../_generated/server";
import { getAuthenticatedUser, requireAuthId } from "../auth/helpers";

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
  handler: async (ctx, _args) => await getAuthenticatedUser(ctx),
});
