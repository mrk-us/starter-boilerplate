import { tryCatchRaw } from "@repo/shared";

// oxlint-disable-next-line repo/no-unsafe-dictionary-type -- formatValue prints any value safely.
type LogFields = Readonly<Record<string, unknown>>;

type Level = "debug" | "error" | "info" | "warn";

type Write = (...parts: readonly unknown[]) => void;

export interface Logger {
  readonly debug: Write;
  readonly error: Write;
  readonly info: Write;
  readonly warn: Write;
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

// Reads own data properties only so getters never execute inside a log call.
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

export const log = makeLogger({});
