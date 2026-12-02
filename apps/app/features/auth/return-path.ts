// Reject backslashes and whitespace that browsers normalize into another origin.
const SAME_ORIGIN_PATH = /^\/(?![/\\])[^\\\s]*$/u;

export const getReturnPath = (path: unknown): string => {
  if (typeof path !== "string" || !SAME_ORIGIN_PATH.test(path)) {
    return "/";
  }

  return path;
};

export const getSignInDestination = (redirect: string, hash: string) =>
  // A browser can carry the fragment onto /sign-in after a server redirect.
  redirect.includes("#") ? redirect : `${redirect}${hash}`;
