export const readEnv = (name: string): string | undefined => {
  const value = process.env[name];
  return value === "" ? undefined : value;
};

export const requireEnv = (name: string): string => {
  const value = readEnv(name);
  if (value === undefined) {
    throw new Error(`${name} is not set`);
  }
  return value;
};

const HTTP_ADDRESS = /^https?:\/\/[^/]/u;
const TRAILING_SLASH = /\/$/u;

export const appUrl = () => {
  const configured = readEnv("APP_URL") ?? "";
  if (!HTTP_ADDRESS.test(configured)) {
    throw new Error(
      "APP_URL must be set to the app's http or https address on this Convex deployment"
    );
  }
  return configured.replace(TRAILING_SLASH, "");
};
