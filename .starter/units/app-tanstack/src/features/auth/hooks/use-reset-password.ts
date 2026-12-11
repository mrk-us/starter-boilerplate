import { getErrorMessage } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

import { resetPassword as resetPasswordAction } from "@/features/auth/server/account";

interface ResetPasswordData {
  password: string;
  token: string;
}

export const useResetPassword = () => {
  const navigate = useNavigate();

  const { mutateAsync, isPending, error } = useMutation({
    mutationFn: (data: ResetPasswordData) => resetPasswordAction({ data }),
    onSuccess: () => {
      navigate({ search: { notice: "reset" }, to: "/sign-in" });
    },
  });

  return {
    error: error ? new Error(getErrorMessage(error)) : undefined,
    isPending,
    resetPassword: mutateAsync,
  };
};
