"use server";

import { api } from "@repo/backend/convex/_generated/api";
import { createClientProof } from "@repo/backend/convex/auth/proofs";
import type { ClientProof } from "@repo/backend/convex/auth/proofs";
import type { AuthenticateResult } from "@repo/backend/convex/auth/types";
import { getErrorMessage, tryCatch } from "@repo/shared";
import { getSignInUrl, saveSession } from "@workos-inc/authkit-nextjs";
import { ConvexHttpClient } from "convex/browser";
import { headers } from "next/headers";

import { getReturnPath } from "../return-path";

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;

if (!convexUrl) {
  throw new Error("NEXT_PUBLIC_CONVEX_URL is not set");
}

const client = new ConvexHttpClient(convexUrl);

const GOOGLE_OAUTH_PROVIDER = "GoogleOAuth";

export const getGoogleOAuthAuthorizationUrl = async (
  returnTo: string
): Promise<string> => {
  const authorizationUrl = new URL(
    await getSignInUrl({ state: getReturnPath(returnTo) })
  );

  // getSignInUrl creates the sealed state and verifier cookie required by
  // handleAuth. WorkOS rejects the hosted UI screen hint when a social provider
  // is selected directly, so keep the protected flow but remove that hint.
  authorizationUrl.searchParams.set("provider", GOOGLE_OAUTH_PROVIDER);
  authorizationUrl.searchParams.delete("screen_hint");

  return authorizationUrl.toString();
};

/**
 * Sync user to Convex DB after WorkOS authentication
 * Returns true if new user was created, false if already exists
 */
export const syncUserToDb = async (accessToken: string): Promise<boolean> => {
  const authenticatedClient = new ConvexHttpClient(client.url);
  authenticatedClient.setAuth(accessToken);
  const exists = await authenticatedClient.query(
    api.users.queries.userExistsByAuthId,
    {}
  );

  if (exists) {
    return false;
  }

  const { created } = await authenticatedClient.action(
    api.auth.actions.syncCurrentUser,
    {}
  );
  return created;
};

/**
 * Calls an anonymous Convex auth action with the signed address of the visitor.
 * Returns errors, because React replaces the message of a thrown Server Action
 * error in production
 */
const callWithClientProof = async <T>(
  run: (clientProof: ClientProof) => Promise<T>
) => {
  const headersList = await headers();
  const { data, error } = await tryCatch(
    createClientProof(headersList.get("x-forwarded-for")).then(run)
  );

  return error ? { error: getErrorMessage(error) } : data;
};

const startSession = async (authResponse: AuthenticateResult) => {
  await syncUserToDb(authResponse.accessToken);

  const headersList = await headers();
  const host = headersList.get("host") || "localhost:3001";
  const protocol = host.includes("localhost") ? "http" : "https";

  // Save session (tokens stay server-side)
  await saveSession(
    {
      accessToken: authResponse.accessToken,
      impersonator: undefined,
      refreshToken: authResponse.refreshToken,
      user: authResponse.user,
    },
    `${protocol}://${host}/sign-in`
  );
};

/**
 * Sign in with email/password and save session
 */
export const signIn = async (data: { email: string; password: string }) =>
  await callWithClientProof(async (clientProof) => {
    await startSession(
      await client.action(api.auth.actions.authenticateWithPassword, {
        clientProof,
        email: data.email,
        password: data.password,
      })
    );
    return { success: true };
  });

/**
 * Sets the first password of a new account with the token its code earned,
 * and saves the session that follows. `signedIn` is false when the password
 * is set but sign-in did not work.
 */
export const setFirstPassword = async (data: {
  password: string;
  token: string;
}) =>
  await callWithClientProof(async (clientProof) => {
    const authResponse = await client.action(
      api.auth.actions.setFirstPassword,
      { clientProof, password: data.password, token: data.token }
    );

    if (authResponse === null) {
      return { signedIn: false };
    }

    await startSession(authResponse);
    return { signedIn: true };
  });

export const createAccount = async (data: {
  email: string;
  linkToken?: string;
}) =>
  await callWithClientProof((clientProof) =>
    client.action(api.auth.actions.createUserAccount, {
      clientProof,
      email: data.email,
      linkToken: data.linkToken,
    })
  );

export const verifySignUpCode = async (data: {
  code: string;
  email: string;
  linkToken?: string;
}) =>
  await callWithClientProof((clientProof) =>
    client.action(api.auth.actions.verifySignUpCode, {
      clientProof,
      code: data.code,
      email: data.email,
      linkToken: data.linkToken,
    })
  );

export const requestPasswordReset = async (email: string) =>
  await callWithClientProof((clientProof) =>
    client.action(api.auth.actions.requestPasswordReset, {
      clientProof,
      email,
    })
  );

export const resetPassword = async (data: {
  password: string;
  token: string;
}) =>
  await callWithClientProof((clientProof) =>
    client.action(api.auth.actions.resetPasswordWithToken, {
      clientProof,
      newPassword: data.password,
      token: data.token,
    })
  );
