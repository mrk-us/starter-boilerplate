/**
 * Read one deployment variable by name, when the function that needs it runs.
 * An empty value counts as unset.
 */
export const readEnv = (name: string): string | undefined => {
  const value = process.env[name];
  return value === "" ? undefined : value;
};

/** Read a variable that must be set, or throw an error that names it. */
export const requireEnv = (name: string): string => {
  const value = readEnv(name);
  if (value === undefined) {
    throw new Error(`${name} is not set`);
  }
  return value;
};

const HTTP_ADDRESS = /^https?:\/\/[^/]/u;
const TRAILING_SLASH = /\/$/u;

/**
 * The app's address, which email and billing links lead to. It has no
 * default: a deployment without APP_URL would send people's reset tokens to
 * their own localhost, so it fails instead.
 */
export const appUrl = () => {
  const configured = readEnv("APP_URL") ?? "";
  if (!HTTP_ADDRESS.test(configured)) {
    throw new Error(
      "APP_URL must be set to the app's http or https address on this Convex deployment"
    );
  }
  return configured.replace(TRAILING_SLASH, "");
};
