// WorkOS SDK aborts after 60 s and retries 408, 429, and 5xx itself; do not retry here.
import { parseAppError } from "@repo/shared";
import { WorkOS } from "@workos-inc/node";

import { readEnv } from "../env";
import { ERROR_MESSAGE } from "../errors/constants";
import { describeDetails, log } from "../log";
import { ExternalServiceError, reasonForStatus } from "../services";

type UserManagement = WorkOS["userManagement"];

// Read env lazily without importing AuthKit, which throws at module load when unset.
export const workosConfig = () => ({
  apiKey: readEnv("WORKOS_API_KEY"),
  clientId: readEnv("WORKOS_CLIENT_ID"),
});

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

export const workosErrorCode = (error: ExternalServiceError) =>
  parseAppError(error.cause).code;

export const workosOauthError = (error: ExternalServiceError) => {
  const value: unknown =
    error.cause instanceof Error
      ? Object.getOwnPropertyDescriptor(error.cause, "error")?.value
      : undefined;
  return typeof value === "string" ? value : undefined;
};

export const workosFailureSummary = (failure: ExternalServiceError) => {
  const details =
    failure.cause instanceof Error ? describeDetails(failure.cause) : "";
  const summary = `${failure.operation} failed: ${failure.reason._tag}`;
  return details === "" ? summary : `${summary} (${details})`;
};

// WorkOS SDK copies response text (which can include emails or account IDs) into error.message.
export const loggableWorkosFailure = (failure: ExternalServiceError) =>
  failure.cause instanceof Error &&
  typeof Object.getOwnPropertyDescriptor(failure.cause, "status")?.value ===
    "number"
    ? workosFailureSummary(failure)
    : failure;
