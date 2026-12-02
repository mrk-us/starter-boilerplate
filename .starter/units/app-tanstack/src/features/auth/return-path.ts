// Reject backslashes and whitespace that browsers normalize into another origin.
const SAME_ORIGIN_PATH = /^\/(?![/\\])[^\\\s]*$/u;

export const OAUTH_ERROR_REDIRECT = "/sign-in?error=oauth";

export const getReturnPath = (path: unknown): string => {
  if (typeof path !== "string" || !SAME_ORIGIN_PATH.test(path)) {
    return "/";
  }

  return path;
};

export const getSignInDestination = (
  redirect: string | undefined,
  hash: string
) =>
  // A browser can carry the fragment onto /sign-in after a server redirect.
  // The original HTTP request never includes it in the redirect search param.
  redirect && !redirect.includes("#")
    ? `${redirect}${hash}`
    : (redirect ?? "/");
