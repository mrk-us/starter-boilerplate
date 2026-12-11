"use client";

import { useConvexAction } from "@convex-dev/react-query";
import { api } from "@repo/backend/convex/_generated/api";
import { getErrorMessage, toDisplayError, tryCatch } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";
import { useAuth } from "@workos-inc/authkit-nextjs/components";
import { unstable_rethrow, useRouter } from "next/navigation";
import { startTransition, useCallback, useState } from "react";

export const DELETE_ACCOUNT_KEY = ["deleteAccount"];

type SignOutState =
  | { state: "idle" }
  | { state: "signingOut" }
  | { error: string; state: "failed" };

export const useDeleteAccount = () => {
  const router = useRouter();
  const { signOut } = useAuth();
  const deleteUser = useConvexAction(api.users.actions.deleteUser);
  const [signOutState, setSignOutState] = useState<SignOutState>({
    state: "idle",
  });

  const finishSignOut = useCallback(() => {
    setSignOutState({ state: "signingOut" });
    startTransition(async () => {
      try {
        await signOut();
        router.push("/sign-in");
      } catch (error) {
        unstable_rethrow(error);
        setSignOutState({
          error: "We could not sign you out. Try again.",
          state: "failed",
        });
      }
    });
  }, [router, signOut]);

  const { isSuccess: isDeleted, mutateAsync } = useMutation({
    mutationFn: () => deleteUser({}),
    mutationKey: DELETE_ACCOUNT_KEY,
    onError: (error) => {
      console.error(getErrorMessage(error));
    },
    onSuccess: finishSignOut,
  });

  const deleteAccount = async () => {
    const { cause, error } = await tryCatch(mutateAsync());
    if (error) {
      throw toDisplayError(cause);
    }
  };

  return {
    deleteAccount,
    finishSignOut,
    isDeleted,
    isSigningOut: signOutState.state === "signingOut",
    signOutError:
      signOutState.state === "failed" ? signOutState.error : undefined,
  };
};
