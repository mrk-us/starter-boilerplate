import { getErrorMessage } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

import { setFirstPassword } from "@/features/auth/server/session";
import { useLeavePage } from "@/features/shared/hooks/use-leave-page";

interface SetPasswordData {
  password: string;
  token: string;
}

export const useSetPassword = (destination: string) => {
  const navigate = useNavigate();
  const { isLeaving, leavePage } = useLeavePage();

  const { mutateAsync, isPending, error } = useMutation({
    mutationFn: (data: SetPasswordData) => setFirstPassword({ data }),
    onSuccess: async ({ signedIn }) => {
      if (!signedIn) {
        await navigate({
          search: { notice: "password-set", redirect: destination },
          to: "/sign-in",
        });
        return;
      }

      // A document navigation, so the server reads the session cookie that
      // the RPC response just set
      leavePage(destination);
    },
  });

  return {
    error: error ? new Error(getErrorMessage(error)) : undefined,
    isPending: isPending || isLeaving,
    setPassword: mutateAsync,
  };
};
