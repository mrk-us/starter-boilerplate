import type { CurrentUser } from "@/features/user/current-user";
import { isPublicPath, isSetupPath } from "@/lib/routes";

type PageAccess =
  | { kind: "show" }
  | { kind: "wait" }
  | { kind: "fail" }
  | { kind: "redirect"; to: "/" | "/setup" };

/** What the page at `pathname` shows this person. */
export const pageAccess = (
  state: CurrentUser["state"],
  pathname: string
): PageAccess => {
  if (isPublicPath(pathname)) {
    return { kind: "show" };
  }
  switch (state) {
    // The proxy redirects a signed-out person on their next navigation
    case "loading":
    case "signedOut": {
      return { kind: "wait" };
    }
    case "failed": {
      return { kind: "fail" };
    }
    case "needsSetup": {
      return isSetupPath(pathname)
        ? { kind: "show" }
        : { kind: "redirect", to: "/setup" };
    }
    case "ready": {
      return isSetupPath(pathname)
        ? { kind: "redirect", to: "/" }
        : { kind: "show" };
    }
    case "deleted": {
      return { kind: "show" };
    }
    default: {
      return state satisfies never;
    }
  }
};
