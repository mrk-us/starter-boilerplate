/**
 * Like `tryCatch`, but `error` is the raw thrown value, unparsed and unlogged:
 * for code that checks an SDK error's status, compares it with an abort
 * reason or only falls back. Test `ok`, not `error`: a thrown `undefined`,
 * `null`, `0` or `""` leaves a falsy `error` on a failure.
 */

interface RawSuccess<T> {
  ok: true;
  data: T;
  error: undefined;
}
interface RawFailure {
  ok: false;
  data: undefined;
  error: unknown;
}
type RawResult<T> = RawSuccess<T> | RawFailure;

const settle = async <T>(promise: Promise<T>): Promise<RawResult<T>> => {
  try {
    return { data: await promise, error: undefined, ok: true };
  } catch (error) {
    return { data: undefined, error, ok: false };
  }
};

/** A function that only throws, which the async overload would also match */
export function tryCatchRaw(fn: () => never): RawResult<never>;

/** Settle a promise, or an async function, into a raw result. */
export function tryCatchRaw<T>(
  input: Promise<T> | (() => Promise<T>)
): Promise<RawResult<T>>;

/**
 * Run a sync function into a raw result. A returned promise is settled, so a
 * function typed `any`, `unknown` or `T | Promise<T>` can give a promise of a
 * result where the type says a result: await the call when that can happen.
 */
export function tryCatchRaw<T>(fn: () => T): RawResult<T>;

export function tryCatchRaw<T>(
  input: Promise<T> | (() => T) | (() => Promise<T>)
): RawResult<T> | Promise<RawResult<T>> {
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
    return { data: undefined, error, ok: false };
  }
}
