import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { ErrorPage } from "@/features/shared/components/error-page";
import { SectionSpinner } from "@/features/shared/components/section-spinner";
import { useCurrentUser } from "@/features/user/hooks";

/**
 * A WorkOS session carries no application metadata, so whether onboarding is
 * finished is only knowable from Convex. That puts this gate on the client,
 * after the user document has loaded, rather than in `beforeLoad`.
 */
const SetupCompleteLayout = () => {
  const { error, isAuthenticated, isLoading, refetch, user } = useCurrentUser();
  const navigate = useNavigate();
  // A failed auth bootstrap resolves to "not authenticated" rather than
  // "loading", and a failed lookup has no profile. Neither must push an
  // onboarded user onto the setup form.
  const lookupFailed = error !== null && user === null;
  const needsSetup =
    !(isLoading || lookupFailed) && isAuthenticated && !user?.setupComplete;

  useEffect(() => {
    if (needsSetup) {
      navigate({ replace: true, to: "/setup" });
    }
  }, [navigate, needsSetup]);

  if (lookupFailed) {
    return <ErrorPage onRetry={() => refetch()} />;
  }

  if (isLoading || needsSetup) {
    return <SectionSpinner />;
  }

  return <Outlet />;
};

export const Route = createFileRoute("/_authenticated/_setup-complete")({
  component: SetupCompleteLayout,
});
