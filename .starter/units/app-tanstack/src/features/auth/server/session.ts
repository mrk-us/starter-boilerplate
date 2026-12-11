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

/**
 * Persists a WorkOS session. AuthKit has no sign-in-with-tokens helper, so the
 * session is sealed with the cookie password and TTL `AuthKitCore` uses and
 * saved through the storage adapter. Tokens never reach the client.
 */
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

/** Signs in with email and password and persists the WorkOS session. */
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

/**
 * Sets the first password of a new account with the token its code earned,
 * and persists the session that follows. `signedIn` is false when the password
 * is set but sign-in did not work.
 */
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
