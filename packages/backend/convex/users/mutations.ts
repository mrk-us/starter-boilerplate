import { APP_NAME } from "@repo/config";
import { ConvexError, v } from "convex/values";

import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { internalMutation } from "../_generated/server";
import { AUTH_ERROR_CODE } from "../auth/constants";
import { fromAddress, resend } from "../emails/index";
import { ERROR_MESSAGE } from "../errors/constants";
import { log } from "../log";

export const recordUserDeletion = async (ctx: MutationCtx, authId: string) => {
  const deletedUser = await ctx.db
    .query("deletedUsers")
    .withIndex("authId", (q) => q.eq("authId", authId))
    .unique();

  if (!deletedUser) {
    await ctx.db.insert("deletedUsers", { authId });
  }
  return deletedUser !== null;
};

const isNewerName = (user: Doc<"users">, updatedAt: string) =>
  user.nameUpdatedAt === undefined || updatedAt > user.nameUpdatedAt;

export const createUserIfMissing = internalMutation({
  args: {
    authId: v.string(),
    email: v.string(),
    name: v.string(),
    profilePictureUrl: v.optional(v.string()),
    profileUpdatedAt: v.string(),
  },
  handler: async (ctx, args) => {
    const existingUser = await ctx.db
      .query("users")
      .withIndex("authId", (q) => q.eq("authId", args.authId))
      .unique();

    if (existingUser) {
      return { created: false, userId: existingUser._id };
    }

    const deletedUser = await ctx.db
      .query("deletedUsers")
      .withIndex("authId", (q) => q.eq("authId", args.authId))
      .unique();

    if (deletedUser) {
      throw new ConvexError({
        code: AUTH_ERROR_CODE.NOT_AUTHENTICATED,
        message: ERROR_MESSAGE.NOT_AUTHENTICATED,
      });
    }

    const userId = await ctx.db.insert("users", {
      ...args,
      setupComplete: false,
    });

    return { created: true, userId };
  },
  returns: v.object({ created: v.boolean(), userId: v.id("users") }),
});

export const updateUserName = internalMutation({
  args: {
    authId: v.string(),
    name: v.string(),
    updatedAt: v.string(),
  },
  handler: async (ctx, args) => {
    // Get the user from the database (direct db query)
    const user = await ctx.db
      .query("users")
      .withIndex("authId", (q) => q.eq("authId", args.authId))
      .unique();

    // If the user is not found, log an error
    if (!user) {
      log.error("[updateUserName] User not found:", args.authId);
      return { success: false };
    }

    if (isNewerName(user, args.updatedAt)) {
      await ctx.db.patch(user._id, {
        name: args.name,
        nameUpdatedAt: args.updatedAt,
      });
    }

    // Return success
    return { success: true };
  },
});

export const completeSetupInternal = internalMutation({
  args: {
    authId: v.string(),
    name: v.string(),
    updatedAt: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("authId", (q) => q.eq("authId", args.authId))
      .unique();

    if (!user) {
      log.error("[completeSetupInternal] User not found:", args.authId);
      return { success: false };
    }

    await ctx.db.patch(user._id, {
      ...(isNewerName(user, args.updatedAt) && {
        name: args.name,
        nameUpdatedAt: args.updatedAt,
      }),
      setupComplete: true,
    });

    // Send welcome email only when the setup completes for the first time
    if (!user.setupComplete) {
      await ctx.scheduler.runAfter(
        0,
        internal.emails.actions.sendWelcomeEmail,
        { name: args.name, userId: user._id }
      );
    }

    return { success: true };
  },
});

export const queueWelcomeEmail = internalMutation({
  args: {
    html: v.string(),
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user) {
      return;
    }

    await resend.sendEmail(ctx, {
      from: fromAddress(),
      html: args.html,
      subject: `Welcome to ${APP_NAME}`,
      to: user.email,
    });
  },
});

export const deleteUser = internalMutation({
  args: {
    authId: v.string(),
  },
  handler: async (ctx, args) => {
    await recordUserDeletion(ctx, args.authId);

    const user = await ctx.db
      .query("users")
      .withIndex("authId", (q) => q.eq("authId", args.authId))
      .unique();

    // User may already be deleted - idempotency check
    if (!user) {
      log.warn("[deleteUser] User not found:", args.authId);
      return { success: true };
    }

    await ctx.db.delete(user._id);

    return { success: true };
  },
});
