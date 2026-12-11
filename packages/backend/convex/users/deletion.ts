import { components, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { log } from "../log";
import { recordUserDeletion } from "./mutations";

const findStripeCustomerId = async (
  ctx: MutationCtx,
  user: Doc<"users">
): Promise<string | undefined> => {
  if (user.stripeCustomerId !== undefined) {
    return user.stripeCustomerId;
  }
  const customer = await ctx.runQuery(
    components.stripe.public.getCustomerByUserId,
    { userId: user._id }
  );
  return customer?.stripeCustomerId;
};

/**
 * Remove what the app keeps for a user deleted in WorkOS: its mark of a first
 * password not yet set and its record, and start ending its billing. The
 * user.deleted webhook and the sign-up cleanup both call it, in either order.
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

  // In-app deletion cancels billing before it deletes the WorkOS user and
  // this record. A deletion made in WorkOS reaches only this webhook, and
  // without this record the person has no way into the billing portal.
  const stripeCustomerId = await findStripeCustomerId(ctx, user);
  if (stripeCustomerId) {
    await ctx.scheduler.runAfter(
      0,
      internal.billing.actions.cancelDeletedUserBilling,
      { attempt: 0, authId: user.authId, stripeCustomerId }
    );
  }

  await ctx.db.delete(user._id);
};

/**
 * Whether the account's owner got in, which WorkOS may not show: only a
 * signed-in person finishes setup, saves a name or opens billing, which
 * creates a Stripe customer.
 */
export const isAccountInUse = async (ctx: MutationCtx, authId: string) => {
  const user = await ctx.db
    .query("users")
    .withIndex("authId", (q) => q.eq("authId", authId))
    .unique();
  if (!user) {
    return false;
  }
  return (
    user.setupComplete === true ||
    user.nameUpdatedAt !== undefined ||
    (await findStripeCustomerId(ctx, user)) !== undefined
  );
};
