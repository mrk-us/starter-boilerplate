import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { ErrorPage } from "@/features/shared/components/error-page";
import { SectionSpinner } from "@/features/shared/components/section-spinner";
import { useCurrentUser } from "@/features/user/hooks";

const SetupCompleteLayout = () => {
  const { refetch, state } = useCurrentUser();
  const navigate = useNavigate();

  useEffect(() => {
    if (state === "needsSetup") {
      navigate({ replace: true, to: "/setup" });
    }
  }, [navigate, state]);

  if (state === "failed") {
    return <ErrorPage onRetry={() => refetch()} />;
  }

  if (state === "loading" || state === "needsSetup" || state === "signedOut") {
    return <SectionSpinner />;
  }

  return <Outlet />;
};

export const Route = createFileRoute("/_authenticated/_setup-complete")({
  component: SetupCompleteLayout,
});
