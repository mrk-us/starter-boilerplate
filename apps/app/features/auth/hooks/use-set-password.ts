"use client";

import { getErrorMessage } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { setFirstPassword } from "@/features/auth/server";
import { useLeavePage } from "@/features/shared/hooks/use-leave-page";

interface SetPasswordData {
  password: string;
  token: string;
}

export const useSetPassword = (destination: string) => {
  const router = useRouter();
  const { isLeaving, leavePage } = useLeavePage();

  const { mutateAsync, isPending, error } = useMutation({
    mutationFn: async (data: SetPasswordData) => {
      const result = await setFirstPassword(data);

      if ("error" in result) {
        throw new Error(result.error);
      }

      return result;
    },
    onSuccess: ({ signedIn }) => {
      if (!signedIn) {
        router.push(
          `/sign-in?${new URLSearchParams({ notice: "password-set", redirect: destination })}`
        );
        return;
      }

      // A document navigation, so the server reads the session cookie that
      // the action's response just set
      leavePage(destination);
    },
  });

  return {
    error: error ? new Error(getErrorMessage(error)) : undefined,
    isPending: isPending || isLeaving,
    setPassword: mutateAsync,
  };
};
