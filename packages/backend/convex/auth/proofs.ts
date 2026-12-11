// The app server imports createClientProof from here too
import { requireEnv } from "../env";

const encoder = new TextEncoder();

// Long enough to choose a password after entering the code, short enough that
// a token left in an open tab soon stops working.
const SET_PASSWORD_TOKEN_TTL_MS = 30 * 60 * 1000;

// Outlives the 10-minute code, and a day of new codes asked for from the page
// the link opened. A forwarded link stays bounded by its own rate limit.
const EMAIL_LINK_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

/** The address of a visitor, signed by the app server */
export interface ClientProof {
  address: string;
  proof: string;
}

// The app server and Convex both hold this key, so setup needs no new secret.
const importSigningKey = () =>
  crypto.subtle.importKey(
    "raw",
    encoder.encode(requireEnv("WORKOS_API_KEY")),
    { hash: "SHA-256", name: "HMAC" },
    false,
    ["sign", "verify"]
  );

const sign = async (label: string, value: string) => {
  const signature = await crypto.subtle.sign(
    "HMAC",
    await importSigningKey(),
    encoder.encode(`${label}:${value}`)
  );

  return Array.from(new Uint8Array(signature), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
};

// crypto.subtle.verify takes the same time for each wrong signature.
const verify = async (label: string, value: string, signature: string) =>
  await crypto.subtle.verify(
    "HMAC",
    await importSigningKey(),
    Uint8Array.from(signature.match(/../gu) ?? [], (pair) =>
      Number.parseInt(pair, 16)
    ),
    encoder.encode(`${label}:${value}`)
  );

/**
 * Convex cannot see the address of a caller, so the app server signs it. Only
 * the last X-Forwarded-For entry comes from the nearest proxy. The client can
 * write the entries before it.
 */
export const createClientProof = async (
  forwardedFor: string | null | undefined
): Promise<ClientProof> => {
  const address = forwardedFor?.split(",").pop()?.trim() ?? "";

  return { address, proof: await sign("client", address) };
};

export const isClientProofValid = ({ address, proof }: ClientProof) =>
  verify("client", address, proof);

/**
 * Proves that this client entered the emailed code for this account, so it may
 * choose the account's first password until the token expires. Its label keeps
 * it from passing as any other proof, and it names one account.
 */
export const createSetPasswordToken = async (authId: string) => {
  const expiresAt = Date.now() + SET_PASSWORD_TOKEN_TTL_MS;
  const signature = await sign("set-password", `${authId}:${expiresAt}`);
  return `${authId}.${expiresAt}.${signature}`;
};

/** The account a valid, unexpired token names, or null. */
export const readSetPasswordToken = async (token: string) => {
  const [authId = "", expiresAt = "", signature = "", ...rest] =
    token.split(".");

  const valid =
    rest.length === 0 &&
    Number(expiresAt) > Date.now() &&
    (await verify("set-password", `${authId}:${expiresAt}`, signature));

  return valid ? authId : null;
};

/**
 * Proves only that this client received an email we sent to this address, so
 * its code attempts use their own limit, which no one without the mailbox can
 * spend. It verifies nothing and sets nothing.
 */
export const createEmailLinkToken = async (email: string) => {
  const expiresAt = Date.now() + EMAIL_LINK_TOKEN_TTL_MS;
  return `${expiresAt}.${await sign("email-link", `${email}:${expiresAt}`)}`;
};

export const isEmailLinkTokenValid = async (email: string, token: string) => {
  const [expiresAt = "", signature = "", ...rest] = token.split(".");

  return (
    rest.length === 0 &&
    Number(expiresAt) > Date.now() &&
    (await verify("email-link", `${email}:${expiresAt}`, signature))
  );
};
