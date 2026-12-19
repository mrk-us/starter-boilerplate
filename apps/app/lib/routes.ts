export const PUBLIC_ROUTE_PATTERNS = [
  "/sign-in(.*)",
  "/sign-up(.*)",
  "/forgot-password(.*)",
  "/reset-password(.*)",
  "/verify-email(.*)",
  "/callback(.*)",
] as const;

export const SETUP_ROUTE_PATTERN = "/setup(.*)";

export const isPublicPath = (pathname: string): boolean =>
  PUBLIC_ROUTE_PATTERNS.some((pattern) => {
    // Convert glob pattern to regex: "/sign-in(.*)" -> /^\/sign-in.*$/
    const regexPattern = pattern.replace("(.*)", ".*");
    const regex = new RegExp(`^${regexPattern}$`, "u");
    return regex.test(pathname);
  });

// Emailed links carry a token for the account or email they act on, so they
// open even in a browser that is already signed in.
const EMAILED_LINK_PATHS = new Set(["/reset-password", "/verify-email"]);

export const isEmailedLinkPath = (pathname: string): boolean =>
  EMAILED_LINK_PATHS.has(pathname);

export const isSetupPath = (pathname: string): boolean => {
  const regex = new RegExp(
    `^${SETUP_ROUTE_PATTERN.replace("(.*)", ".*")}$`,
    "u"
  );
  return regex.test(pathname);
};
