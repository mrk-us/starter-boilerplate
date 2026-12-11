import { APP_NAME } from "@repo/config";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { VerifyEmailForm } from "@/features/auth/components";
import { getReturnPath } from "@/features/auth/return-path";

export const Route = createFileRoute("/_auth/verify-email")({
  component: VerifyEmailForm,
  head: () => ({ meta: [{ title: `Verify your email | ${APP_NAME}` }] }),
  validateSearch: z.object({
    // The email the code went to, from sign-up, sign-in or the emailed link.
    email: z.string().optional(),
    // Where sign-in was headed before it asked for verification.
    redirect: z.string().transform(getReturnPath).optional().catch(undefined),
    // The emailed link's token, which gives the code its own rate limit.
    token: z.string().optional(),
  }),
});
