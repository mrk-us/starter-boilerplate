import { ConvexError } from "convex/values";

import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";
import { ERROR_MESSAGE } from "../errors/constants";
import { AUTH_ERROR_CODE } from "./constants";

export const getAuthId = async (
  ctx: QueryCtx | MutationCtx | ActionCtx
): Promise<string | null> => {
  const identity = await ctx.auth.getUserIdentity();

  if (!identity) {
    return null;
  }

  return identity.subject;
};

export const requireAuthId = async (
  ctx: QueryCtx | MutationCtx | ActionCtx
): Promise<string> => {
  const authId = await getAuthId(ctx);

  if (!authId) {
    throw new ConvexError({
      code: AUTH_ERROR_CODE.NOT_AUTHENTICATED,
      message: ERROR_MESSAGE.NOT_AUTHENTICATED,
    });
  }

  return authId;
};

export const getAuthenticatedUser = async (ctx: QueryCtx | MutationCtx) => {
  const authId = await getAuthId(ctx);

  if (!authId) {
    return null;
  }

  return ctx.db
    .query("users")
    .withIndex("authId", (q) => q.eq("authId", authId))
    .unique();
};

export const requireUser = async (ctx: QueryCtx | MutationCtx) => {
  const user = await getAuthenticatedUser(ctx);

  if (!user) {
    throw new ConvexError({
      code: AUTH_ERROR_CODE.NOT_AUTHENTICATED,
      message: ERROR_MESSAGE.NOT_AUTHENTICATED,
    });
  }

  return user;
};
