/**
 * How a call to an outside service failed, as what the caller can do next:
 * retry, tell the person, or log a fault in the setup.
 */
export type ExternalServiceReason =
  | { readonly _tag: "InvalidCredentials" }
  | { readonly _tag: "PermissionDenied" }
  | { readonly _tag: "RateLimited"; readonly retryAfterSeconds?: number }
  // The service did not do the work, so a retry cannot do it twice
  | { readonly _tag: "Refused"; readonly status: number }
  // No answer, or a 5xx. A write may or may not have happened
  | { readonly _tag: "Unavailable" }
  | { readonly _tag: "InvalidResponse" }
  | { readonly _tag: "NotConfigured" };

export class ExternalServiceError extends Error {
  readonly operation: string;
  readonly reason: ExternalServiceReason;

  constructor(
    message: string,
    options: {
      readonly cause?: unknown;
      readonly operation: string;
      readonly reason: ExternalServiceReason;
    }
  ) {
    super(message, { cause: options.cause });
    this.name = "ExternalServiceError";
    this.operation = options.operation;
    this.reason = options.reason;
  }
}

/** Classify a failed call by its HTTP status, including an SDK rejecting a 2xx body. */
export const reasonForStatus = (
  status: number,
  retryAfterSeconds?: number
): ExternalServiceReason => {
  if (status >= 200 && status < 300) {
    return { _tag: "InvalidResponse" };
  }
  if (status === 401) {
    return { _tag: "InvalidCredentials" };
  }
  if (status === 403) {
    return { _tag: "PermissionDenied" };
  }
  if (status === 429) {
    return { _tag: "RateLimited", retryAfterSeconds };
  }
  if (status === 408 || status >= 500) {
    return { _tag: "Unavailable" };
  }
  return { _tag: "Refused", status };
};

/**
 * Await `promise`, and answer a service failure with `handle`, which may
 * return a value or throw. Any other error, such as a `ConvexError` or a bug,
 * passes through unchanged.
 */
export const catchServiceError = async <A, B>(
  promise: Promise<A>,
  handle: (failure: ExternalServiceError) => B | Promise<B>
): Promise<A | B> => {
  try {
    return await promise;
  } catch (error) {
    if (!(error instanceof ExternalServiceError)) {
      throw error;
    }
    return await handle(error);
  }
};
