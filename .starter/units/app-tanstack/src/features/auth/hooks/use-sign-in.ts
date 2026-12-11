import { getErrorMessage } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";

import { getSignInDestination } from "@/features/auth/return-path";
import { signIn as signInAction } from "@/features/auth/server/session";
import { useLeavePage } from "@/features/shared/hooks/use-leave-page";

interface SignInData {
  email: string;
  password: string;
}

export const useSignIn = () => {
  const { redirect } = useSearch({ from: "/_auth/sign-in" });
  const { isLeaving, leavePage } = useLeavePage();

  const { mutateAsync, isPending, error } = useMutation({
    mutationFn: (data: SignInData) => signInAction({ data }),
    // A document navigation rather than a client-side one: the session cookie
    // was just set on the RPC response, and only a fresh request lets the
    // server pick it up when rendering the destination.
    onSuccess: () =>
      leavePage(getSignInDestination(redirect, window.location.hash)),
  });

  return {
    error: error ? new Error(getErrorMessage(error)) : undefined,
    isPending: isPending || isLeaving,
    signIn: mutateAsync,
  };
};
