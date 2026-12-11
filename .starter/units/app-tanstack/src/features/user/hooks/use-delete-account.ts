import { useConvexAction } from "@convex-dev/react-query";
import { api } from "@repo/backend/convex/_generated/api";
import { getErrorMessage, toDisplayError, tryCatch } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";
import { useAuth } from "@workos/authkit-tanstack-react-start/client";
import { useCallback, useState } from "react";

export const DELETE_ACCOUNT_KEY = ["deleteAccount"];

type SignOutState =
  | { state: "idle" }
  | { state: "signingOut" }
  | { error: string; state: "failed" };

export const useDeleteAccount = () => {
  const { signOut } = useAuth();
  const deleteUser = useConvexAction(api.users.actions.deleteUser);
  const [signOutState, setSignOutState] = useState<SignOutState>({
    state: "idle",
  });

  const finishSignOut = useCallback(async () => {
    setSignOutState({ state: "signingOut" });
    // signOut ends the WorkOS session and navigates the document, so it also
    // stands in for the post-delete redirect.
    const { error } = await tryCatch(
      signOut({ returnTo: new URL("/sign-in", window.location.origin).href })
    );
    if (error) {
      setSignOutState({
        error: "We could not sign you out. Try again.",
        state: "failed",
      });
    }
  }, [signOut]);

  const { isSuccess: isDeleted, mutateAsync } = useMutation({
    mutationFn: () => deleteUser({}),
    mutationKey: DELETE_ACCOUNT_KEY,
    onError: (error) => {
      console.error(getErrorMessage(error));
    },
    onSuccess: () => {
      void finishSignOut();
    },
  });

  const deleteAccount = async () => {
    const { cause, error } = await tryCatch(mutateAsync());
    if (error) {
      throw toDisplayError(cause);
    }
  };

  return {
    deleteAccount,
    finishSignOut: () => {
      void finishSignOut();
    },
    isDeleted,
    isSigningOut: signOutState.state === "signingOut",
    signOutError:
      signOutState.state === "failed" ? signOutState.error : undefined,
  };
};
