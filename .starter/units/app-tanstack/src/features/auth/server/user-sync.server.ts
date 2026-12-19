import { api } from "@repo/backend/convex/_generated/api";
import { ConvexHttpClient } from "convex/browser";

const convexUrl = import.meta.env.VITE_CONVEX_URL;

if (!convexUrl) {
  throw new Error("VITE_CONVEX_URL environment variable is not set");
}

export const convexHttpClient = new ConvexHttpClient(convexUrl);

export const syncUserToDb = async (accessToken: string): Promise<boolean> => {
  // A request-specific client prevents concurrent sign-ins sharing tokens.
  const client = new ConvexHttpClient(convexHttpClient.url);
  client.setAuth(accessToken);
  const exists = await client.query(api.users.queries.userExistsByAuthId, {});

  if (exists) {
    return false;
  }

  const { created } = await client.action(api.auth.actions.syncCurrentUser, {});

  return created;
};
