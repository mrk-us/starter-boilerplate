/**
 * WorkOS user management, through the WorkOS SDK. The SDK aborts an attempt
 * after 60 s and retries 408, 429 and 5xx answers itself, so nothing here
 * retries. A write that still fails as Unavailable may have applied.
 */
import { parseAppError } from "@repo/shared";
import { WorkOS } from "@workos-inc/node";

import { readEnv } from "../env";
import { ERROR_MESSAGE } from "../errors/constants";
import { describeDetails, log } from "../log";
import { ExternalServiceError, reasonForStatus } from "../services";

type UserManagement = WorkOS["userManagement"];

/**
 * WorkOS's variables, read on each call as the AuthKit component reads its
 * own. This module never loads the AuthKit client, which throws at load
 * without them, so a deployment without them fails each call as NotConfigured.
 */
export const workosConfig = () => ({
  apiKey: readEnv("WORKOS_API_KEY"),
  clientId: readEnv("WORKOS_CLIENT_ID"),
});

/** The HTTP status an SDK error carries, when WorkOS answered. */
const statusOf = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "status" in error &&
  typeof error.status === "number"
    ? error.status
    : undefined;

const userManagement = (operation: string): UserManagement => {
  const { apiKey, clientId } = workosConfig();
  if (apiKey === undefined || clientId === undefined) {
    // The sign-in pages show this error's message, so the setup detail goes
    // only to the deployment's logs
    log.error("WORKOS_API_KEY and WORKOS_CLIENT_ID must be set");
    throw new ExternalServiceError(ERROR_MESSAGE.UNKNOWN, {
      operation,
      reason: { _tag: "NotConfigured" },
    });
  }
  return new WorkOS(apiKey, { clientId }).userManagement;
};

/** One SDK method, rejecting with an ExternalServiceError. */
const request =
  <Args extends readonly unknown[], A>(
    operation: string,
    method: (users: UserManagement) => (...args: Args) => Promise<A>
  ) =>
  async (...args: Args): Promise<A> => {
    const users = userManagement(operation);
    try {
      return await method(users).call(users, ...args);
    } catch (error) {
      const status = statusOf(error);
      // The message is WorkOS's own, which can name the person, so no answer
      // carries it and logs take `loggableWorkosFailure` in its place
      throw new ExternalServiceError(parseAppError(error).message, {
        cause: error,
        operation,
        reason:
          status === undefined
            ? { _tag: "Unavailable" }
            : reasonForStatus(status),
      });
    }
  };

/** The WorkOS operations the backend uses, one request each. */
export const workosApi = {
  authenticateWithPassword: request(
    "authenticateWithPassword",
    (users) => users.authenticateWithPassword
  ),
  createPasswordReset: request(
    "createPasswordReset",
    (users) => users.createPasswordReset
  ),
  createUser: request("createUser", (users) => users.createUser),
  deleteUser: request("deleteUser", (users) => users.deleteUser),
  getEmailVerification: request(
    "getEmailVerification",
    (users) => users.getEmailVerification
  ),
  getPasswordReset: request(
    "getPasswordReset",
    (users) => users.getPasswordReset
  ),
  getUser: request("getUser", (users) => users.getUser),
  listUsers: request("listUsers", (users) => users.listUsers),
  resetPassword: request("resetPassword", (users) => users.resetPassword),
  sendVerificationEmail: request(
    "sendVerificationEmail",
    (users) => users.sendVerificationEmail
  ),
  updateUser: request("updateUser", (users) => users.updateUser),
  verifyEmail: request("verifyEmail", (users) => users.verifyEmail),
};

/** The code WorkOS gave a refusal, such as `email_verification_required`. */
export const workosErrorCode = (error: ExternalServiceError) =>
  parseAppError(error.cause).code;

/** The OAuth error WorkOS gave a refusal, such as `invalid_client`, if any. */
export const workosOauthError = (error: ExternalServiceError) => {
  const value: unknown =
    error.cause instanceof Error
      ? Object.getOwnPropertyDescriptor(error.cause, "error")?.value
      : undefined;
  return typeof value === "string" ? value : undefined;
};

/**
 * What failed, for the owner: the operation, the reason and the SDK fields
 * the logger prints, such as the code, OAuth error, status and request id.
 * WorkOS's message and error description stay out, as they can repeat the email.
 */
export const workosFailureSummary = (failure: ExternalServiceError) => {
  const details =
    failure.cause instanceof Error ? describeDetails(failure.cause) : "";
  const summary = `${failure.operation} failed: ${failure.reason._tag}`;
  return details === "" ? summary : `${summary} (${details})`;
};

/**
 * What to log for a WorkOS failure. When WorkOS answered, the SDK copied its
 * text, which can hold the email or the account's id, into the message, so
 * only the summary goes. Without an answer the text is ours or the runtime's.
 */
export const loggableWorkosFailure = (failure: ExternalServiceError) =>
  failure.cause instanceof Error &&
  typeof Object.getOwnPropertyDescriptor(failure.cause, "status")?.value ===
    "number"
    ? workosFailureSummary(failure)
    : failure;
