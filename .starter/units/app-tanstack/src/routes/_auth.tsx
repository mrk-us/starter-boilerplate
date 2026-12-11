import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { getReturnPath } from "@/features/auth/return-path";

const AuthLayout = () => (
  <div className="size-screen bg-surface flex h-svh flex-row items-center p-5 *:w-full *:flex-1">
    <div>
      <Outlet />
    </div>

    <div className="corner-superellipse/1.2 bg-page hidden self-stretch rounded-3xl lg:block" />
  </div>
);

// Emailed links carry a token for the account or email they act on, so they
// open even in a browser that is already signed in.
const EMAILED_LINK_PATHS = new Set(["/reset-password", "/verify-email"]);

export const Route = createFileRoute("/_auth")({
  beforeLoad: ({ context, location }) => {
    if (context.user && !EMAILED_LINK_PATHS.has(location.pathname)) {
      throw redirect({
        href: getReturnPath(
          new URLSearchParams(location.searchStr).get("redirect")
        ),
      });
    }
  },
  component: AuthLayout,
});
