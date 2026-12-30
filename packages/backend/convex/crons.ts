import { cronJobs } from "convex/server";

import { internal } from "./_generated/api";
import { readEnv } from "./env";

const crons = cronJobs();

crons.interval(
  "Clean up email history",
  { hours: 1 },
  internal.emails.cloudflare.cleanup
);

if (readEnv("CLOUDFLARE_EMAIL_QUEUE_ID")) {
  crons.interval(
    "Log Cloudflare email delivery issues",
    { minutes: 5 },
    internal.emails.events.logDeliveryIssues
  );
}

// Daily at 04:00 UTC: a fixed hour, so the run does not move with each deploy
const SIGN_UP_CLEANUP_SCHEDULE = "0 4 * * *";

crons.cron(
  "Delete unverified sign-ups",
  SIGN_UP_CLEANUP_SCHEDULE,
  internal.auth.actions.cleanupUnverifiedSignUps,
  {}
);

export default crons;
