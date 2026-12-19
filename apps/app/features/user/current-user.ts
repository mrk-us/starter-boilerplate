import type { api } from "@repo/backend/convex/_generated/api";
import type { FunctionReturnType } from "convex/server";

type User = NonNullable<
  FunctionReturnType<typeof api.users.queries.getCurrentUser>
>;

// Convex briefly reports loading and signedOut on token change, so both retain the previous user.
export type CurrentUser =
  | { state: "loading" | "signedOut"; user: User | null }
  // The record can be missing until the sign-in sync creates it
  | { state: "needsSetup"; user: User | null }
  | { state: "ready"; user: User }
  | { state: "failed"; user: null }
  // The account is gone and only the sign-out is left
  | { state: "deleted"; user: null };

export const toCurrentUser = ({
  auth,
  isDeletingAccount,
  query,
}: {
  auth: { isAuthenticated: boolean; isLoading: boolean };
  isDeletingAccount: boolean;
  query: {
    data: User | null | undefined;
    isError: boolean;
    isPending: boolean;
  };
}): CurrentUser => {
  const user = query.data ?? null;

  if (auth.isLoading || (auth.isAuthenticated && query.isPending)) {
    return { state: "loading", user };
  }
  if (!auth.isAuthenticated) {
    return { state: "signedOut", user };
  }
  if (user) {
    return user.setupComplete
      ? { state: "ready", user }
      : { state: "needsSetup", user };
  }
  if (query.isError) {
    return { state: "failed", user };
  }
  return { state: isDeletingAccount ? "deleted" : "needsSetup", user };
};
