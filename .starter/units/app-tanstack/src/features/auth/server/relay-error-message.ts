import { getErrorMessage, tryCatch } from "@repo/shared";

// Seroval copies own properties of thrown errors to the browser; rethrow only the parsed message.
export const relayErrorMessage = async <T>(call: Promise<T>) => {
  const { data, error } = await tryCatch(call);

  if (error) {
    throw new Error(getErrorMessage(error));
  }

  return data;
};
