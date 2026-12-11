// Reject backslashes and whitespace that browsers normalize into another origin.
const SAME_ORIGIN_PATH = /^\/(?![/\\])[^\\\s]*$/u;

// Google sign-in carries the path as AuthKit's OAuth state, which AuthKit
// refuses above 2,048 bytes. An encoded path is ASCII, so bytes equal length.
const MAX_RETURN_PATH_LENGTH = 2048;

const PARSE_BASE = "http://return-path.invalid";

export const OAUTH_ERROR_REDIRECT = "/sign-in?error=oauth";

/**
 * A same-origin path, percent-encoded so it is a valid Location header and
 * short enough for OAuth state, or "/" when it is neither.
 */
export const getReturnPath = (path: unknown): string => {
  if (typeof path !== "string" || !SAME_ORIGIN_PATH.test(path)) {
    return "/";
  }

  const url = new URL(path, PARSE_BASE);
  const encodedPath = `${url.pathname}${url.search}${url.hash}`;

  if (
    url.origin !== PARSE_BASE ||
    !SAME_ORIGIN_PATH.test(encodedPath) ||
    encodedPath.length > MAX_RETURN_PATH_LENGTH
  ) {
    return "/";
  }

  return encodedPath;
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
