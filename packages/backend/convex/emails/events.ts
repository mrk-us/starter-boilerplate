import { vOnEmailEventArgs } from "@convex-dev/resend";

import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { log } from "../log";

export const handleResendEventWebhook = internalMutation({
  args: vOnEmailEventArgs,
  handler: async (ctx, args) => {
    switch (args.event.type) {
      case "email.failed": {
        log
          .with({
            emailId: args.id,
            reason: args.event.data.failed.reason,
            subject: args.event.data.subject,
            to: args.event.data.to,
          })
          .error("Email failed:");

        const user = await ctx.runQuery(internal.users.queries.getUserByEmail, {
          email: args.event.data.to,
        });
        if (user) {
          log.error("Failed to send email to user:", user._id);
        }
        break;
      }

      case "email.bounced": {
        log
          .with({
            emailId: args.id,
            subject: args.event.data.subject,
            to: args.event.data.to,
          })
          .warn("Email bounced:");

        const user = await ctx.runQuery(internal.users.queries.getUserByEmail, {
          email: args.event.data.to,
        });
        if (user) {
          log
            .with({ email: user.email, userId: user._id })
            .error("Email bounced for user:");
        }
        break;
      }

      case "email.complained": {
        log
          .with({
            emailId: args.id,
            subject: args.event.data.subject,
            to: args.event.data.to,
          })
          .warn("Email marked as spam:");

        const user = await ctx.runQuery(internal.users.queries.getUserByEmail, {
          email: args.event.data.to,
        });
        if (user) {
          log
            .with({ email: user.email, userId: user._id })
            .error("Spam complaint from user:");
        }
        break;
      }

      case "email.delivered": {
        // Delivered events are expected and high-volume; avoid noisy logging.
        break;
      }

      default: {
        break;
      }
    }
  },
});
