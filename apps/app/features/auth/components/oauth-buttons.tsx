"use client";

import { Button } from "@repo/ui/components";
import { FormErrorContent } from "@repo/ui/components/form/form-errors";
import { IconBrandGoogle } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import {
  getReturnPath,
  getSignInDestination,
} from "@/features/auth/return-path";
import { getGoogleOAuthAuthorizationUrl } from "@/features/auth/server";
import { useLeavePage } from "@/features/shared/hooks/use-leave-page";

export const OAuthButtons = ({ callbackError }: { callbackError?: string }) => {
  const searchParams = useSearchParams();
  const [error, setError] = useState<string | undefined>();
  const { isLeaving, leavePage } = useLeavePage();

  // Screen readers skip an alert that is already in the page when it loads, so
  // the callback error is added after hydration rather than rendered on the server.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect, react/no-deriving-state-in-effects -- deriving the error during render would put the alert in the server HTML, where screen readers skip it.
    setError(callbackError);
  }, [callbackError]);

  const { isPending, mutate: signInWithGoogle } = useMutation({
    mutationFn: async () => {
      const authorizationUrl = await getGoogleOAuthAuthorizationUrl(
        getSignInDestination(
          getReturnPath(searchParams.get("redirect")),
          window.location.hash
        )
      );

      // A top-level redirect keeps the authorization flow in the current
      // browser session. Popups can be blocked or open in another session.
      leavePage(authorizationUrl);
    },
    onError: () => setError("We couldn't start sign-in. Please try again."),
    onMutate: () => setError(undefined),
  });

  return (
    <div className="flex flex-col gap-2">
      <Button
        className="w-full"
        onClick={() => signInWithGoogle()}
        pending={isPending || isLeaving}
        type="button"
      >
        <IconBrandGoogle className="fill-primary-foreground/25 size-4 stroke-none" />
        Continue with Google
      </Button>
      <FormErrorContent errors={error} />
    </div>
  );
};
