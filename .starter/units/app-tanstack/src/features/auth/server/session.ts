import { api } from "@repo/backend/convex/_generated/api";
import type { AuthenticateResult } from "@repo/backend/convex/auth/types";
import {
  setPasswordSchema,
  signInSchema,
} from "@repo/backend/convex/auth/validation";
import { createServerFn } from "@tanstack/react-start";
import { getConfig, sessionEncryption } from "@workos/authkit-session";
import { getAuthkit } from "@workos/authkit-tanstack-react-start";

import { getClientProof } from "./client-proof.server";
import { relayErrorMessage } from "./relay-error-message";
import { convexHttpClient, syncUserToDb } from "./user-sync.server";

// AuthKit has no sign-in-with-tokens helper, so seal with AuthKitCore's cookie password and TTL.
const saveSession = async (authResponse: AuthenticateResult) => {
  await syncUserToDb(authResponse.accessToken);

  const authkit = await getAuthkit();
  const sealedSession = await sessionEncryption.sealData(
    {
      accessToken: authResponse.accessToken,
      impersonator: undefined,
      refreshToken: authResponse.refreshToken,
      user: authResponse.user,
    },
    { password: getConfig("cookiePassword"), ttl: 0 }
  );

  // Inside a server function the AuthKit request middleware is active, so it
  // puts this `Set-Cookie` on the RPC response.
  await authkit.saveSession(undefined, sealedSession);
};

export const signIn = createServerFn({ method: "POST" })
  .validator(signInSchema)
  .handler(async ({ data }) => {
    const authResponse = await relayErrorMessage(
      convexHttpClient.action(api.auth.actions.authenticateWithPassword, {
        clientProof: await getClientProof(),
        email: data.email,
        password: data.password,
      })
    );

    await saveSession(authResponse);
  });

export const setFirstPassword = createServerFn({ method: "POST" })
  .validator(setPasswordSchema)
  .handler(async ({ data }) => {
    const authResponse = await relayErrorMessage(
      convexHttpClient.action(api.auth.actions.setFirstPassword, {
        clientProof: await getClientProof(),
        password: data.password,
        token: data.token,
      })
    );

    if (authResponse === null) {
      return { signedIn: false };
    }

    await saveSession(authResponse);
    return { signedIn: true };
  });
