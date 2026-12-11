"use client";

import { getErrorMessage } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";

import { verifySignUpCode } from "@/features/auth/server";

interface VerifyEmailData {
  code: string;
  email: string;
  linkToken?: string;
}

export const useVerifyEmail = () => {
  const { mutateAsync, isPending, error } = useMutation({
    mutationFn: async (data: VerifyEmailData) => {
      const result = await verifySignUpCode(data);

      if ("error" in result) {
        throw new Error(result.error);
      }

      return result;
    },
  });

  return {
    error: error ? new Error(getErrorMessage(error)) : undefined,
    isPending,
    verifyEmail: mutateAsync,
  };
};
