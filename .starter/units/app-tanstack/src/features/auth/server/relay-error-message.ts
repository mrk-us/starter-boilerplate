import { getErrorMessage, tryCatch } from "@repo/shared";

/**
 * Server function errors are serialized to the browser, and seroval copies an
 * error's own properties across, so only the parsed message goes, never the
 * raw Convex request id and source location.
 */
export const relayErrorMessage = async <T>(call: Promise<T>) => {
  const { data, error } = await tryCatch(call);

  if (error) {
    throw new Error(getErrorMessage(error));
  }

  return data;
};
