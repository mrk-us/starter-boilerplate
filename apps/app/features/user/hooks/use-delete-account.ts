"use client";

import { useConvexAction } from "@convex-dev/react-query";
import { api } from "@repo/backend/convex/_generated/api";
import { getErrorMessage } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";
import { useAuth } from "@workos-inc/authkit-nextjs/components";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useRef } from "react";

export const useDeleteAccount = () => {
  const router = useRouter();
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
      try {
        await signOut();
      } catch (signOutError) {
        // Next.js reports the sign-out redirect as an error
        unstable_rethrow(signOutError);
        throw new Error(
          "Your account was deleted, but we could not sign you out. Try again.",
          { cause: signOutError }
        );
      }
    },
    onError: (mutationError) => {
      console.error(getErrorMessage(mutationError));
    },
    onSuccess: () => {
      router.push("/sign-in");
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
