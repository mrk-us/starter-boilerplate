import { tryCatchRaw } from "@repo/shared";

/** Values a logger adds to each of its lines, such as `emailId`. */
// oxlint-disable-next-line repo/no-unsafe-dictionary-type -- formatValue prints any value safely.
type LogFields = Readonly<Record<string, unknown>>;

type Level = "debug" | "error" | "info" | "warn";

type Write = (...parts: readonly unknown[]) => void;

export interface Logger {
  readonly debug: Write;
  readonly error: Write;
  readonly info: Write;
  readonly warn: Write;
  /** A logger that adds `fields` to each line, after this logger's own. */
  readonly with: (fields: LogFields) => Logger;
}

// A label stays one `label=value` token
const LABEL_SEPARATORS = /[\s="]/gu;

// A cause chain longer than this is cut, so a long or cyclic chain still ends
const MAX_CAUSE_DEPTH = 5;

const UNPRINTABLE = "[unprintable value]";

// A log call never throws: a value that neither JSON nor String can print,
// such as a cyclic object without a prototype, becomes a placeholder
const formatValue = (value: unknown): string => {
  if (typeof value === "string") {
    return value;
  }
  const json = tryCatchRaw(() => JSON.stringify(value) ?? String(value));
  if (json.ok) {
    return json.data;
  }
  const text = tryCatchRaw(() => String(value));
  return text.ok ? text.data : UNPRINTABLE;
};

/**
 * Fields an SDK error keeps outside its message and stack, such as its code,
 * HTTP status and request id. Only these print, as text or numbers: others,
 * such as `raw` and `headers`, can hold the API key or a person's details.
 */
const ERROR_DETAILS = [
  "type",
  "rawType",
  "code",
  "error",
  "decline_code",
  "param",
  "status",
  "statusCode",
  "requestId",
  "requestID",
] as const;

// An OAuth error code, such as `invalid_client`. Other errors can hold free
// text in a field named `error`, so only a value of this form prints.
const OAUTH_ERROR_CODE = /^[\w.-]{1,64}$/u;

const isPrintable = (key: string, value: unknown) =>
  typeof value === "number" ||
  (typeof value === "string" &&
    value !== "" &&
    (key !== "error" || OAUTH_ERROR_CODE.test(value)));

/**
 * An error's ERROR_DETAILS as `key=value` words. Reads data properties only,
 * so a getter never runs inside a log call.
 */
export const describeDetails = (error: Error) =>
  ERROR_DETAILS.flatMap((key) => {
    const value = Object.getOwnPropertyDescriptor(error, key)?.value;
    return isPrintable(key, value) ? [`${key}=${String(value)}`] : [];
  }).join(" ");

const describeError = (error: Error) => {
  const text = error.stack ?? `${error.name}: ${error.message}`;
  const details = describeDetails(error);
  return details === "" ? text : `${text}\n[details]: ${details}`;
};

/**
 * The error, then each cause below it as `[cause]: ...`, since a service
 * error keeps the SDK's own error and message in its cause.
 */
const formatError = (error: Error) => {
  const lines = [describeError(error)];
  const seen = new Set<unknown>([error]);
  let { cause } = error;
  for (
    let depth = 0;
    depth < MAX_CAUSE_DEPTH && cause !== undefined;
    depth += 1
  ) {
    if (seen.has(cause)) {
      lines.push("[cause]: [circular]");
      return lines.join("\n");
    }
    seen.add(cause);
    lines.push(
      `[cause]: ${cause instanceof Error ? describeError(cause) : formatValue(cause)}`
    );
    cause = cause instanceof Error ? cause.cause : undefined;
  }
  if (cause !== undefined) {
    lines.push("[cause]: ...");
  }
  return lines.join("\n");
};

/**
 * One line: the message parts, then each field as `key=value`, then any
 * `Error` among the parts on the lines below. Convex stamps each line with its
 * time and level, so the line leaves them out. Pass a secret's name, never its
 * value: nothing here can tell a secret from other text.
 */
const formatLine = (parts: readonly unknown[], fields: LogFields) => {
  const words: string[] = [];
  const errors: string[] = [];
  for (const part of parts) {
    if (part instanceof Error) {
      errors.push(formatError(part));
    } else {
      words.push(formatValue(part));
    }
  }
  for (const [key, value] of Object.entries(fields)) {
    words.push(
      `${key.replaceAll(LABEL_SEPARATORS, "_")}=${formatValue(value)}`
    );
  }
  return [words.join(" "), ...errors].join("\n");
};

const makeLogger = (fields: LogFields): Logger => {
  // The console method is read on each write, so a test's spy sees the line
  const write =
    (level: Level): Write =>
    (...parts) => {
      console[level](formatLine(parts, fields));
    };
  return {
    debug: write("debug"),
    error: write("error"),
    info: write("info"),
    warn: write("warn"),
    with: (more) => makeLogger({ ...fields, ...more }),
  };
};

/**
 * The backend's leveled logger. Each level goes to its console method, so
 * `log.error` reaches `console.error`, and Convex shows and filters it as an
 * error.
 */
export const log = makeLogger({});
