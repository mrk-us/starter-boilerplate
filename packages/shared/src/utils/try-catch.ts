import type { AppError } from "../errors/types";
import { parseAppError } from "./parse-errors";

interface Success<T> {
  ok: true;
  data: T;
  error: undefined;
  cause?: undefined;
}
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

// Keeps () => never from matching the async overload.
export function tryCatch(fn: () => never): Result<never>;

export function tryCatch<T>(
  input: Promise<T> | (() => Promise<T>)
): Promise<Result<T>>;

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
