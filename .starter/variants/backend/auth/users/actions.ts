"use node";

import { tryCatchRaw } from "@repo/shared";
import { ConvexError, v } from "convex/values";

import { internal } from "../_generated/api";
import { action } from "../_generated/server";
import { AUTH_ERROR_CODE } from "../auth/constants";
import { requireAuthId } from "../auth/helpers";
import { loggableWorkosFailure, workosApi } from "../auth/workos";
import { ERROR_CODE, ERROR_MESSAGE } from "../errors/constants";
import { log } from "../log";
import { assertWithinRateLimit, rateLimiter } from "../ratelimiter";
import { catchServiceError } from "../services";
import { userSchema } from "./validation";

/**
 * A name a person typed, trimmed and checked
 */
const parseName = (name: string) => {
  const parsed = userSchema.shape.name.safeParse(name.trim());
  if (!parsed.success) {
    throw new ConvexError({
      code: ERROR_CODE.INVALID_INPUT,
      message: parsed.error.issues[0]?.message ?? "Invalid name",
    });
  }
  return parsed.data;
};

const updateUserFailed = () =>
  new ConvexError({
    code: AUTH_ERROR_CODE.UPDATE_USER_FAILED,
    message: ERROR_MESSAGE.UNKNOWN,
  });

/** Set the name in WorkOS; a WorkOS failure is logged and answered generically. */
const updateWorkOSName = (
  options: Parameters<typeof workosApi.updateUser>[0]
) =>
  catchServiceError(workosApi.updateUser(options), (failure) => {
    log.error("Failed to update WorkOS user:", loggableWorkosFailure(failure));
    throw updateUserFailed();
  });

/**
 * Update user's name (updates both WorkOS and Convex DB)
 */
export const updateName = action({
  args: {
    name: v.string(),
  },
  handler: async (ctx, args) => {
    const authId = await requireAuthId(ctx);
    const name = parseName(args.name);
    assertWithinRateLimit(
      await rateLimiter.limit(ctx, "profileUpdate", { key: authId })
    );

    const workosUser = await updateWorkOSName({
      firstName: name,
      lastName: "",
      userId: authId,
    });

    const { success } = await ctx.runMutation(
      internal.users.mutations.updateUserName,
      { authId, name, updatedAt: workosUser.updatedAt }
    );

    if (!success) {
      throw updateUserFailed();
    }

    return { success: true };
  },
});

/**
 * Complete user setup (updates WorkOS with name, marks setupComplete in DB)
 * User should already exist from auth callback - this just completes their profile
 */
export const completeSetup = action({
  args: {
    name: v.string(),
  },
  handler: async (ctx, args) => {
    const authId = await requireAuthId(ctx);
    const name = parseName(args.name);
    assertWithinRateLimit(
      await rateLimiter.limit(ctx, "profileUpdate", { key: authId })
    );

    const workosUser = await updateWorkOSName({
      firstName: name,
      userId: authId,
    });

    // Update Convex DB and send welcome email
    const { success } = await ctx.runMutation(
      internal.users.mutations.completeSetupInternal,
      { authId, name, updatedAt: workosUser.updatedAt }
    );

    if (!success) {
      throw updateUserFailed();
    }

    return { success: true };
  },
});

/**
 * Public action: Delete user account from WorkOS and the database
 */
export const deleteUser = action({
  args: {},
  handler: async (ctx) => {
    const authId = await requireAuthId(ctx);

    const { ok, retryAfter } = await rateLimiter.limit(ctx, "deleteUser", {
      key: authId,
    });

    if (!ok) {
      throw new ConvexError({
        code: ERROR_CODE.RATE_LIMITED,
        message: `Too many attempts. Please try again in ${Math.ceil(retryAfter / 3_600_000)} hours.`,
      });
    }

    await catchServiceError(workosApi.deleteUser(authId), (failure) => {
      log.error(
        "Failed to delete user from auth provider:",
        loggableWorkosFailure(failure)
      );
      throw new ConvexError({
        code: AUTH_ERROR_CODE.DELETE_USER_FAILED,
        message: ERROR_MESSAGE.UNKNOWN,
      });
    });

    // WorkOS deletion succeeded, so a failed database delete is logged
    // and left to the user.deleted webhook
    const deleted = await tryCatchRaw(() =>
      ctx.runMutation(internal.users.mutations.deleteUser, { authId })
    );
    if (!deleted.ok) {
      log.error("[deleteUser] Failed to delete user from db:", deleted.error);
    }

    return { success: true };
  },
});
