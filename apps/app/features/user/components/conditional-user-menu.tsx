"use client";

import { usePathname } from "next/navigation";

import { UserMenu } from "./user-menu";

const AUTH_PATHS = new Set([
  "/sign-in",
  "/sign-up",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
]);

export const ConditionalUserMenu = () => {
  const pathname = usePathname();

  // Don't show UserMenu on auth pages
  if (AUTH_PATHS.has(pathname)) {
    return null;
  }

  return <UserMenu />;
};
