import { getErrorMessage } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";

import { createAccount } from "@/features/auth/server/account";

export const useSignUp = () => {
  const { mutateAsync, isPending, error } = useMutation({
    mutationFn: (data: { email: string; linkToken?: string }) =>
      createAccount({ data }),
  });

  return {
    error: error ? new Error(getErrorMessage(error)) : undefined,
    isPending,
    signUp: (email: string, linkToken?: string) =>
      mutateAsync({ email, linkToken }),
  };
};
