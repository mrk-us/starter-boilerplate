"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import type { ReactNode } from "react";

import { useReloadOnLostSession } from "@/features/auth/hooks/use-reload-on-lost-session";
import { ErrorPage } from "@/features/shared/components/error-page";
import { SectionSpinner } from "@/features/shared/components/section-spinner";
import { useCurrentUser } from "@/features/user/hooks";
import { isPublicPath, isSetupPath } from "@/lib/routes";

/*
 * AuthProvider
 * - Provides Convex auth boundary
 * - Redirects users who haven't completed setup to /setup
 */
export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const router = useRouter();
  const pathname = usePathname();
  const { error, isAuthenticated, isLoading, refetch, user } = useCurrentUser();
  useReloadOnLostSession();

  const isAuthPage = isPublicPath(pathname);
  const isSetupPage = isSetupPath(pathname);
  const needsSetup = isAuthenticated && user && !user.setupComplete;

  // Setup redirect (authenticated users only)
  useEffect(() => {
    if (!isAuthenticated || isLoading || !user) {
      return;
    }

    if (needsSetup && !isSetupPage) {
      router.replace("/setup");
    } else if (!needsSetup && isSetupPage) {
      router.replace("/");
    }
  }, [isAuthenticated, isLoading, user, needsSetup, isSetupPage, router]);

  // Auth pages render immediately
  if (isAuthPage) {
    return children;
  }

  // Wait for auth to resolve
  if (isLoading) {
    return <SectionSpinner />;
  }

  // Without the profile, SetupGuard would send an onboarded user to setup
  if (error && !user) {
    return <ErrorPage onRetry={() => refetch()} />;
  }

  // Not authenticated - middleware redirects
  if (!isAuthenticated) {
    return null;
  }

  // Needs setup but not on setup page - block while redirecting
  if (needsSetup && !isSetupPage) {
    return null;
  }

  // Completed setup but on setup page - block while redirecting
  if (!needsSetup && isSetupPage && user) {
    return null;
  }

  return children;
};
