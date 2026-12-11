import { UNKNOWN_ERROR } from "../errors";
import type { AppError } from "../errors/types";
import { tryCatchRaw } from "./try-catch-raw";

const CONVEX_ERROR_PATTERN = /ConvexError: (?<json>\{.*\})/u;
// Convex adds this to server failures that are not a ConvexError
const CONVEX_SERVER_FAILURE_PATTERN = /\[Request ID: [^\]]*\]/u;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** The value's code and message, or undefined when either is not text. */
const errorFields = (value: unknown): Partial<AppError> | undefined => {
  if (!isObject(value)) {
    return undefined;
  }
  const { code, message } = value;
  return (code === undefined || typeof code === "string") &&
    (message === undefined || typeof message === "string")
    ? { code, message }
    : undefined;
};

const toAppError = (value: unknown): AppError => {
  const fields = errorFields(value);
  return {
    code: fields?.code ?? UNKNOWN_ERROR.code,
    message: fields?.message ?? UNKNOWN_ERROR.message,
  };
};

export const parseAppError = (error: unknown): AppError => {
  if (isObject(error) && isObject(error.data)) {
    return toAppError(error.data);
  }

  if (error instanceof Error) {
    // The Convex HTTP client flattens a ConvexError into the message of a
    // plain Error, so this comes before the message is read as it stands.
    const json = error.message.match(CONVEX_ERROR_PATTERN)?.groups?.json;
    if (json) {
      return toAppError(tryCatchRaw((): unknown => JSON.parse(json)).data);
    }

    // Other Convex server failures. Their message can contain function paths
    // and stack text, so it goes to the log and not to the user.
    if (CONVEX_SERVER_FAILURE_PATTERN.test(error.message)) {
      console.error(error);
      return UNKNOWN_ERROR;
    }
  }

  if (isObject(error) && Array.isArray(error.errors)) {
    const nested = errorFields(error.errors[0]);
    if (nested?.code !== undefined && nested.message !== undefined) {
      return { code: nested.code, message: nested.message };
    }
  }
  if (errorFields(error)?.message) {
    return toAppError(error);
  }
  if (error instanceof Error) {
    return { code: UNKNOWN_ERROR.code, message: error.message };
  }
  return UNKNOWN_ERROR;
};

export const getErrorMessage = (error: unknown): string =>
  parseAppError(error).message;

/**
 * An Error to throw where a person reads the failure, such as from a form's
 * submit validator: its message is what `getErrorMessage` gives, and its
 * cause keeps what failed.
 */
export const toDisplayError = (error: unknown): Error =>
  new Error(getErrorMessage(error), { cause: error });

export const getErrorCode = (error: unknown): string =>
  parseAppError(error).code;
