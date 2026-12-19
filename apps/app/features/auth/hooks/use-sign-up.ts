"use client";

import { getErrorMessage } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";

import { createAccount } from "@/features/auth/server";

export const useSignUp = () => {
  const { mutateAsync, isPending, error } = useMutation({
    mutationFn: async (data: { email: string; linkToken?: string }) => {
      const result = await createAccount(data);

      if ("error" in result) {
        throw new Error(result.error);
      }
    },
  });

  return {
    error: error ? new Error(getErrorMessage(error)) : undefined,
    isPending,
    signUp: (email: string, linkToken?: string) =>
      mutateAsync({ email, linkToken }),
  };
};
