import { useConvexAction } from "@convex-dev/react-query";
import { api } from "@repo/backend/convex/_generated/api";
import { getErrorMessage, tryCatch } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";
import { useAuth } from "@workos/authkit-tanstack-react-start/client";
import { useRef } from "react";

export const useDeleteAccount = () => {
  const { signOut } = useAuth();

  const deleteUser = useConvexAction(api.users.actions.deleteUser);

  // A retry after a failed sign-out must not delete the account again
  const isDeletedRef = useRef<boolean>(false);

  const { mutateAsync, isPending, isError, error, isSuccess } = useMutation({
    mutationFn: async () => {
      if (!isDeletedRef.current) {
        await deleteUser();
        isDeletedRef.current = true;
      }
      // signOut ends the WorkOS session and navigates the document, so it also
      // stands in for the post-delete redirect.
      const { error: signOutError } = await tryCatch(
        signOut({
          returnTo: new URL("/sign-in", window.location.origin).href,
        })
      );
      if (signOutError) {
        throw new Error(
          "Your account was deleted, but we could not sign you out. Try again.",
          { cause: signOutError }
        );
      }
    },
    onError: (mutationError) => {
      console.error(getErrorMessage(mutationError));
    },
  });

  return {
    deleteAccount: mutateAsync,
    error: error ? getErrorMessage(error) : null,
    isError,
    isPending,
    isSuccess,
  };
};
