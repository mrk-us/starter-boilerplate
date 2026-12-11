import { getErrorMessage } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";

import { verifySignUpCode } from "@/features/auth/server/account";

interface VerifyEmailData {
  code: string;
  email: string;
  linkToken?: string;
}

export const useVerifyEmail = () => {
  const { mutateAsync, isPending, error } = useMutation({
    mutationFn: (data: VerifyEmailData) => verifySignUpCode({ data }),
  });

  return {
    error: error ? new Error(getErrorMessage(error)) : undefined,
    isPending,
    verifyEmail: mutateAsync,
  };
};
