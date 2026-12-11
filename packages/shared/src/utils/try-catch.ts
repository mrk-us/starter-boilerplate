import type { AppError } from "../errors/types";
import { parseAppError } from "./parse-errors";

/**
 * Returns `{ data, error }` instead of throwing. Pass a promise for one async
 * call, `await tryCatch(load(id))`; an async function for several steps or a
 * transform; or a sync function, without `await`, for sync work.
 */

interface Success<T> {
  ok: true;
  data: T;
  error: undefined;
  cause?: undefined;
}
/** `error` is always an `AppError` object; `cause` is the raw thrown value. */
interface Failure {
  ok: false;
  data: undefined;
  error: AppError;
  cause: unknown;
}
type Result<T> = Success<T> | Failure;

const fail = (cause: unknown): Failure => ({
  cause,
  data: undefined,
  error: parseAppError(cause),
  ok: false,
});

const settle = async <T>(promise: Promise<T>): Promise<Result<T>> => {
  try {
    return { data: await promise, error: undefined, ok: true };
  } catch (error) {
    return fail(error);
  }
};

/** A function that only throws, which the async overload would also match */
export function tryCatch(fn: () => never): Result<never>;

/** Settle a promise, or an async function, into a result. */
export function tryCatch<T>(
  input: Promise<T> | (() => Promise<T>)
): Promise<Result<T>>;

/**
 * Run a sync function into a result. A returned promise is settled, so a function typed `any`, `unknown` or `T | Promise<T>` can give
 * a promise of a result where the type says a result: await the call then.
 */
export function tryCatch<T>(fn: () => T): Result<T>;

export function tryCatch<T>(
  input: Promise<T> | (() => T) | (() => Promise<T>)
): Result<T> | Promise<Result<T>> {
  if (input instanceof Promise) {
    return settle(input);
  }

  try {
    const result = input();
    if (result instanceof Promise) {
      return settle(result);
    }

    return { data: result, error: undefined, ok: true };
  } catch (error) {
    return fail(error);
  }
}
