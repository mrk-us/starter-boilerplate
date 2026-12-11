"use client";

import { getErrorMessage } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { resetPassword as resetPasswordAction } from "@/features/auth/server";

interface ResetPasswordData {
  password: string;
  token: string;
}

export const useResetPassword = () => {
  const router = useRouter();

  const { mutateAsync, isPending, error } = useMutation({
    mutationFn: async (data: ResetPasswordData) => {
      const result = await resetPasswordAction(data);

      if ("error" in result) {
        throw new Error(result.error);
      }
    },
    onSuccess: () => {
      router.push("/sign-in?notice=reset");
    },
  });

  return {
    error: error ? new Error(getErrorMessage(error)) : undefined,
    isPending,
    resetPassword: mutateAsync,
  };
};
