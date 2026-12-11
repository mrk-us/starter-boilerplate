"use client";

import { getErrorMessage } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";

import { createAccount } from "@/features/auth/server";

/**
 * Starts sign-up, or sends a new code: the server answers the same for every
 * email and emails the next step. The emailed link's token gives a new code
 * its own limit.
 */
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
