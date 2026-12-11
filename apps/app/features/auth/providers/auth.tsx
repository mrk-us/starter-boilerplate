"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import type { ReactNode } from "react";

import { useReloadOnLostSession } from "@/features/auth/hooks/use-reload-on-lost-session";
import { pageAccess } from "@/features/auth/page-access";
import { ErrorPage } from "@/features/shared/components/error-page";
import { SectionSpinner } from "@/features/shared/components/section-spinner";
import { useCurrentUser } from "@/features/user/hooks";

/** Shows each page only to a person who may see it now. */
export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const router = useRouter();
  const pathname = usePathname();
  const { refetch, state } = useCurrentUser();
  useReloadOnLostSession();

  const access = pageAccess(state, pathname);
  const redirectTo = access.kind === "redirect" ? access.to : undefined;

  useEffect(() => {
    if (redirectTo) {
      router.replace(redirectTo);
    }
  }, [redirectTo, router]);

  if (access.kind === "show") {
    return children;
  }
  if (access.kind === "fail") {
    return <ErrorPage onRetry={() => refetch()} />;
  }
  return <SectionSpinner />;
};
