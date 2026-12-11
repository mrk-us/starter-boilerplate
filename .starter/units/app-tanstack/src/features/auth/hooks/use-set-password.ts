import { getErrorMessage } from "@repo/shared";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

import { setFirstPassword } from "@/features/auth/server/session";

interface SetPasswordData {
  password: string;
  token: string;
}

export const useSetPassword = (destination: string) => {
  const navigate = useNavigate();

  const { mutateAsync, isPending, error } = useMutation({
    mutationFn: (data: SetPasswordData) => setFirstPassword({ data }),
    onSuccess: ({ signedIn }) => {
      if (!signedIn) {
        navigate({
          search: { notice: "password-set", redirect: destination },
          to: "/sign-in",
        });
        return;
      }

      // A document navigation, so the server reads the session cookie that
      // the RPC response just set
      window.location.href = destination;
    },
  });

  return {
    error: error ? new Error(getErrorMessage(error)) : undefined,
    isPending,
    setPassword: mutateAsync,
  };
};
