"use client";

import { convexQuery } from "@convex-dev/react-query";
import { api } from "@repo/backend/convex/_generated/api";
import { useMutationState, useQuery } from "@tanstack/react-query";
import { useConvexAuth } from "convex/react";

import { toCurrentUser } from "@/features/user/current-user";

import { DELETE_ACCOUNT_KEY } from "./use-delete-account";

export const useCurrentUser = () => {
  const auth = useConvexAuth();
  const query = useQuery({
    ...convexQuery(api.users.queries.getCurrentUser, {}),
    enabled: auth.isAuthenticated,
  });
  const deletions = useMutationState({
    filters: {
      mutationKey: DELETE_ACCOUNT_KEY,
      predicate: ({ state }) => state.status !== "error",
    },
  });

  return {
    ...toCurrentUser({ auth, isDeletingAccount: deletions.length > 0, query }),
    refetch: query.refetch,
  };
};
