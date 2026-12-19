export const ERROR_CODE = {
  INVALID_INPUT: "INVALID_INPUT",
  RATE_LIMITED: "RATE_LIMITED",
  UNKNOWN: "UNKNOWN",
} as const;

export const ERROR_MESSAGE = {
  NOT_AUTHENTICATED: "Please sign in to continue",
  UNAUTHORIZED: "You are not authorized to perform this action",
  UNKNOWN: "Something went wrong. Please try again",
} as const;
