import type { MutationCtx } from "../_generated/server";
import { log } from "../log";
import { recordUserDeletion } from "./mutations";

/**
 * Remove what the app keeps for a user deleted in WorkOS: its mark of a first
 * password not yet set and its record. The user.deleted webhook
 * and the sign-up cleanup both call it, in either order.
 */
export const removeDeletedUser = async (ctx: MutationCtx, authId: string) => {
  const alreadyRemoved = await recordUserDeletion(ctx, authId);

  // A deleted account will never set its first password
  const pending = await ctx.db
    .query("pendingPasswords")
    .withIndex("authId", (q) => q.eq("authId", authId))
    .unique();
  if (pending) {
    await ctx.db.delete(pending._id);
  }

  const user = await ctx.db
    .query("users")
    .withIndex("authId", (q) => q.eq("authId", authId))
    .unique();

  // A deletion already recorded means the cleanup, the app or an earlier
  // event removed the user, so only a user the app never knew is warned of
  if (!user) {
    if (!alreadyRemoved) {
      log.warn("User not found for deletion:", authId);
    }
    return;
  }

  await ctx.db.delete(user._id);
};

/**
 * Whether the account's owner got in, which WorkOS may not show: only a
 * signed-in person finishes setup or saves a name.
 */
export const isAccountInUse = async (ctx: MutationCtx, authId: string) => {
  const user = await ctx.db
    .query("users")
    .withIndex("authId", (q) => q.eq("authId", authId))
    .unique();
  return (
    user !== null &&
    (user.setupComplete === true || user.nameUpdatedAt !== undefined)
  );
};
