/**
 * Authentication/authorization error codes
 */
export const AUTH_ERROR_CODE = {
  AUTHENTICATION_FAILED: "AUTHENTICATION_FAILED",
  DELETE_USER_FAILED: "DELETE_USER_FAILED",
  DISPOSABLE_EMAIL: "DISPOSABLE_EMAIL",
  EMAIL_VERIFICATION_FAILED: "EMAIL_VERIFICATION_FAILED",
  NOT_AUTHENTICATED: "NOT_AUTHENTICATED",
  RESET_PASSWORD_FAILED: "RESET_PASSWORD_FAILED",
  SEND_VERIFICATION_EMAIL_FAILED: "SEND_VERIFICATION_EMAIL_FAILED",
  SET_PASSWORD_FAILED: "SET_PASSWORD_FAILED",
  UNAUTHORIZED: "UNAUTHORIZED",
  UPDATE_USER_FAILED: "UPDATE_USER_FAILED",
} as const;

/**
 * WorkOS's default password policy, checked before WorkOS is asked to set a
 * new account's first password. It must match the WorkOS dev and prod password
 * policy (dashboard, Authentication), so the page and WorkOS agree.
 */
export const PASSWORD_POLICY = {
  /** bcrypt ignores everything past 72 bytes, so WorkOS refuses more. */
  maxBytes: 72,
  minLength: 10,
  /** The lowest zxcvbn score WorkOS accepts, from 0 to 4. */
  minScore: 3,
} as const;

/**
 * How long an account that sign-up created stays unverified before the daily
 * cleanup deletes it, counted from sign-up or its latest code.
 */
export const UNVERIFIED_SIGN_UP_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Accounts the cleanup checks in one action, two WorkOS calls each, one at a
 * time. A full batch schedules the next one.
 */
export const SIGN_UP_CLEANUP_BATCH_SIZE = 25;
