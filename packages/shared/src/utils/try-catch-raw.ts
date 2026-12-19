// Check ok, not error: a thrown falsy value leaves error falsy.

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

// Keeps () => never from matching the async overload.
export function tryCatchRaw(fn: () => never): RawResult<never>;

export function tryCatchRaw<T>(
  input: Promise<T> | (() => Promise<T>)
): Promise<RawResult<T>>;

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
