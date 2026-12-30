import { APP_NAME } from "@repo/config";
import { CloudflareEmail, vEmailId } from "convex-cloudflare-email";
import type { Infer } from "convex/values";
import { v } from "convex/values";

import { components, internal } from "../_generated/api";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import {
  internalAction,
  internalMutation,
  internalQuery,
} from "../_generated/server";
import { requireEnv } from "../env";
import { outcome } from "./status";
import { category } from "./validation";

export const email = new CloudflareEmail(components.cloudflareEmail, {
  testMode: false,
});

const message = v.object({
  category,
  html: v.string(),
  subject: v.string(),
  text: v.optional(v.string()),
  to: v.string(),
});

const normalize = (address: string) => address.trim().toLowerCase();

const ACCOUNT_ID = /^[a-f0-9]{32}$/iu;
const LINE_BREAK = /[\r\n]/u;

const validateCredentials = () => {
  if (!ACCOUNT_ID.test(requireEnv("CLOUDFLARE_ACCOUNT_ID"))) {
    throw new Error("CLOUDFLARE_ACCOUNT_ID must contain 32 hexadecimal digits");
  }
  const token = requireEnv("CLOUDFLARE_EMAIL_API_TOKEN");
  if (!token.trim() || LINE_BREAK.test(token)) {
    throw new Error(
      "CLOUDFLARE_EMAIL_API_TOKEN must be a nonblank single line"
    );
  }
};

export const queueEmail = async (
  ctx: MutationCtx,
  { category: kind, ...content }: Infer<typeof message>
) => {
  validateCredentials();
  const emailId = await email.sendEmail(ctx, {
    ...content,
    from: { address: requireEnv("EMAIL_FROM"), name: APP_NAME },
    headers: { "X-Email-Category": kind },
  });
  await ctx.db.insert("emailHistory", {
    category: kind,
    emailId,
    recipient: normalize(content.to),
  });
  return emailId;
};

export const enqueue = internalMutation({
  args: message,
  handler: queueEmail,
  returns: vEmailId,
});

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

const historyArgs = v.object({ email: v.string(), since: v.number() });

const getHistory = async (ctx: QueryCtx, args: Infer<typeof historyArgs>) => {
  const recipient = normalize(args.email);
  const history = await ctx.db
    .query("emailHistory")
    .withIndex("recipient", (q) =>
      q.eq("recipient", recipient).gte("_creationTime", args.since)
    )
    .order("desc")
    .take(20);
  return await Promise.all(
    history.map(async (row) => {
      const status = await email.getStatus(ctx, row.emailId);
      return {
        attempts: status?.attempts,
        category: row.category,
        componentStatus: status?.status,
        createdAt: new Date(row._creationTime).toISOString(),
        emailId: row.emailId,
        error: status?.error,
        messageId: status?.result?.messageId,
        nextAttemptAt: status?.nextAttemptAt
          ? new Date(status.nextAttemptAt).toISOString()
          : undefined,
        outcome: status ? outcome(status, recipient) : "expired",
      };
    })
  );
};

export const recentByRecipient = internalQuery({
  args: historyArgs,
  handler: getHistory,
});

export const byRecipient = internalAction({
  args: { email: v.string() },
  handler: (ctx, args): ReturnType<typeof getHistory> =>
    ctx.runQuery(internal.emails.cloudflare.recentByRecipient, {
      email: args.email,
      since: Date.now() - RETENTION_MS,
    }),
});

const BATCH = 20;

export const cleanup = internalMutation({
  args: {},
  handler: async (ctx) => {
    const count = await email.cleanup(ctx, {
      limit: BATCH,
      olderThanMs: RETENTION_MS,
    });
    const expired = await ctx.db
      .query("emailHistory")
      .withIndex("by_creation_time", (q) =>
        q.lt("_creationTime", Date.now() - RETENTION_MS)
      )
      .take(BATCH);
    for (const row of expired) {
      await ctx.db.delete("emailHistory", row._id);
    }
    if (count === BATCH || expired.length === BATCH) {
      await ctx.scheduler.runAfter(0, internal.emails.cloudflare.cleanup, {});
    }
  },
});
