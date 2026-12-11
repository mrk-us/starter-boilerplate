import { api } from "@repo/backend/convex/_generated/api";
import {
  forgotPasswordSchema,
  resetPasswordSchema,
  signUpSchema,
  verifyEmailSchema,
} from "@repo/backend/convex/auth/validation";
import { createServerFn } from "@tanstack/react-start";

import { getClientProof } from "./client-proof.server";
import { relayErrorMessage } from "./relay-error-message";
import { convexHttpClient } from "./user-sync.server";

export const createAccount = createServerFn({ method: "POST" })
  .validator(signUpSchema)
  .handler(async ({ data }) =>
    relayErrorMessage(
      convexHttpClient.action(api.auth.actions.createUserAccount, {
        clientProof: await getClientProof(),
        email: data.email,
        linkToken: data.linkToken,
      })
    )
  );

export const verifySignUpCode = createServerFn({ method: "POST" })
  .validator(verifyEmailSchema)
  .handler(async ({ data }) =>
    relayErrorMessage(
      convexHttpClient.action(api.auth.actions.verifySignUpCode, {
        clientProof: await getClientProof(),
        code: data.code,
        email: data.email,
        linkToken: data.linkToken,
      })
    )
  );

export const requestPasswordReset = createServerFn({ method: "POST" })
  .validator(forgotPasswordSchema)
  .handler(async ({ data }) =>
    relayErrorMessage(
      convexHttpClient.action(api.auth.actions.requestPasswordReset, {
        clientProof: await getClientProof(),
        email: data.email,
      })
    )
  );

export const resetPassword = createServerFn({ method: "POST" })
  .validator(resetPasswordSchema)
  .handler(async ({ data }) =>
    relayErrorMessage(
      convexHttpClient.action(api.auth.actions.resetPasswordWithToken, {
        clientProof: await getClientProof(),
        newPassword: data.password,
        token: data.token,
      })
    )
  );
