import { cronJobs } from "convex/server";

import { components, internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";

const crons = cronJobs();

const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

crons.interval(
  "Cleanup old Resend emails",
  { hours: 1 },
  internal.crons.cleanupResend
);

// Daily at 04:00 UTC: a fixed hour, so the run does not move with each deploy
const SIGN_UP_CLEANUP_SCHEDULE = "0 4 * * *";

crons.cron(
  "Delete unverified sign-ups",
  SIGN_UP_CLEANUP_SCHEDULE,
  internal.auth.actions.cleanupUnverifiedSignUps,
  {}
);

/**
 * Cleanup old Resend emails
 */
export const cleanupResend = internalMutation({
  args: {},
  handler: async (ctx) => {
    await ctx.scheduler.runAfter(0, components.resend.lib.cleanupOldEmails, {
      olderThan: ONE_WEEK_MS,
    });
    await ctx.scheduler.runAfter(
      0,
      components.resend.lib.cleanupAbandonedEmails,
      { olderThan: ONE_WEEK_MS }
    );
  },
});

export default crons;
